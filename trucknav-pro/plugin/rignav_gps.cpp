// RigNav GPS plugin for Euro Truck Simulator 2 / American Truck Simulator.
//
// Shares the route that the game's own GPS has planned (the purple line you get
// when you pick a destination in the in-game map) so RigNav can show it.
// It reads memory only: it never changes anything in the game, and has no
// steering, input or force-feedback code.
//
// Output: shared memory "Local\RigNavRoute" (see the RouteHeader/RouteItem layout below).
//
// The memory locations it reads (the gps_manager lookup patterns and the route
// structures) come from the ETS2LA plugin, MIT License, Copyright (c) 2024 Dario
// Wouters, https://github.com/ets2la/plugin (based on dariowouters/ts-extra-utilities).
// See ETS2LA-PLUGIN-LICENSE.md. This file is a new, much smaller plugin.
//
// Build (from Linux):  x86_64-w64-mingw32-g++ -O2 -shared -static -o rignav_gps.dll rignav_gps.cpp -Isdk
// Build (Windows MSVC): cl /O2 /LD /EHsc /Isdk rignav_gps.cpp /Fe:rignav_gps.dll

#ifdef RIGNAV_LINUX_TEST
#include "test/winshim.h"
#else
#include <windows.h>
#endif
#include <cstdint>
#include <cstring>
#include <cstdio>
#include <cstdarg>

#include "scssdk_telemetry.h"

#define RIGNAV_EXPORT extern "C" __declspec(dllexport)

// ------------------------------------------------------------------ shared memory layout
static const uint32_t ROUTE_MAGIC = 0x50474e52; // "RNGP"
static const uint32_t ROUTE_VERSION = 1;
static const uint32_t MAX_ITEMS = 16000;

enum : uint32_t {
  STATUS_STARTING = 0,
  STATUS_NO_ROUTE = 1,     // running, no GPS route set
  STATUS_ROUTE = 2,        // items[] hold the current route
  STATUS_UNSUPPORTED = 3,  // memory patterns not found (game version not supported yet)
  STATUS_NOT_DRIVING = 4,  // in menus / loading
};

#pragma pack(push, 1)
struct RouteHeader {          // 128 bytes
  uint32_t magic;             // 0
  uint32_t version;           // 4
  volatile uint32_t seq;      // 8   odd while writing, even when complete
  uint32_t count;             // 12  number of items
  uint32_t status;            // 16
  uint32_t total;             // 20  items in the game's route (may exceed count)
  uint32_t updates;           // 24  how many times the route changed
  uint32_t reserved;          // 28
  char game[64];              // 32  game name + version, e.g. "American Truck Simulator 1.57.1.0s"
  char pad[32];               // 96
};
struct RouteItem {            // 24 bytes, in the game's order
  uint64_t uid;               // map node uid (same as the map files' node uid)
  float x, y, z;              // node world position (metres)
  float distToEnd;            // metres to the end of the route
  // time to the end is not kept: we only need geometry and distance
};
#pragma pack(pop)
static_assert(sizeof(RouteHeader) == 128, "header");
static_assert(sizeof(RouteItem) == 24, "item");
static const DWORD MAP_SIZE = sizeof(RouteHeader) + MAX_ITEMS * sizeof(RouteItem);

// ------------------------------------------------------------------ diagnostic dump (2.13.8 test build)
// To find where the game keeps the pins (waypoints) of a route and the "next destination" distance shown in the route
// advisor, this copies raw bytes (read only) into a second shared memory, "Local\RigNavRouteDbg", which TruckNav Pro
// records with the drive: the gps manager and the route task (0x400 bytes each), 0x100 bytes behind every pointer in
// them, and each route item in full (0x20 bytes). Struct dumps about every 3 s, items when the route changes.
// Layout: 32-byte header (magic "RNGD", version 1, seq odd while writing, used bytes, dumps written), then blocks of
// { uint32 tag, uint32 len, uint64 address, len bytes }. Tags: 1 gps manager, 2 route task, 4 behind a gps manager
// pointer, 5 behind a route task pointer, 6 route items, 7 behind a pointer one level further from the route task.
static const uint32_t DBG_MAGIC = 0x44474e52; // "RNGD"
static const DWORD DBG_SIZE = 2u << 20;
#pragma pack(push, 1)
struct DbgHeader { uint32_t magic, version; volatile uint32_t seq; uint32_t used, dumps, frame; uint64_t base; };
#pragma pack(pop)
static HANDLE g_dbgMap = nullptr;
static DbgHeader* g_dbg = nullptr;

// ------------------------------------------------------------------ state
static scs_log_t g_log = nullptr;
static HANDLE g_map = nullptr;
static RouteHeader* g_hdr = nullptr;
static RouteItem* g_items = nullptr;
static uint64_t g_base = 0, g_size = 0;
static uint64_t g_baseCtrlPtrAddr = 0;   // address of the global base_ctrl pointer
static uint32_t g_gpsOffset = 0;         // gps_manager offset inside game_ctrl
static uint64_t g_gameCtrlDesc = 0;      // unit descriptor of 'game_ctrl' once seen
static uint32_t g_frame = 0;
static uint64_t g_sig[5] = {0};

static void logf(scs_log_type_t type, const char* fmt, ...) {
  if (!g_log) return;
  char buf[512];
  va_list ap; va_start(ap, fmt);
  int n = snprintf(buf, sizeof buf, "[rignav_gps] ");
  vsnprintf(buf + n, sizeof buf - n, fmt, ap);
  va_end(ap);
  g_log(type, buf);
}

// ------------------------------------------------------------------ safe memory helpers
// Cache of the last readable region so checking thousands of nearby pointers is cheap.
static uint64_t g_okLo = 0, g_okHi = 0;
static bool readable(uint64_t p, size_t n) {
  if (p < 0x10000 || p + n < p) return false;
  if (p >= g_okLo && p + n <= g_okHi) return true;
  MEMORY_BASIC_INFORMATION mbi;
  if (!VirtualQuery(reinterpret_cast<void*>(p), &mbi, sizeof mbi)) return false;
  if (mbi.State != MEM_COMMIT) return false;
  if (mbi.Protect & (PAGE_NOACCESS | PAGE_GUARD)) return false;
  const DWORD okProt = PAGE_READONLY | PAGE_READWRITE | PAGE_WRITECOPY | PAGE_EXECUTE_READ | PAGE_EXECUTE_READWRITE | PAGE_EXECUTE_WRITECOPY;
  if (!(mbi.Protect & okProt)) return false;
  uint64_t lo = reinterpret_cast<uint64_t>(mbi.BaseAddress), hi = lo + mbi.RegionSize;
  if (p + n > hi) return readable(hi, p + n - hi);
  g_okLo = lo; g_okHi = hi;
  return true;
}
template <class T> static bool rd(uint64_t p, T& out) {
  if (!readable(p, sizeof(T))) return false;
  memcpy(&out, reinterpret_cast<void*>(p), sizeof(T));
  return true;
}

// ------------------------------------------------------------------ pattern scan (code sections only)
struct PByte { uint8_t v; bool any; };
static int parsePattern(const char* s, PByte* out, int max) {
  int n = 0;
  while (*s && n < max) {
    while (*s == ' ') s++;
    if (!*s) break;
    if (*s == '?') { out[n++] = {0, true}; while (*s == '?') s++; continue; }
    unsigned v; if (sscanf(s, "%2x", &v) != 1) return -1;
    out[n++] = {static_cast<uint8_t>(v), false};
    s += 2;
  }
  return n;
}
static uint64_t scan(const char* pattern) {
  PByte p[64]; int n = parsePattern(pattern, p, 64);
  if (n <= 0) return 0;
  auto dos = reinterpret_cast<IMAGE_DOS_HEADER*>(g_base);
  auto nt = reinterpret_cast<IMAGE_NT_HEADERS64*>(g_base + dos->e_lfanew);
  auto sec = IMAGE_FIRST_SECTION(nt);
  for (int s = 0; s < nt->FileHeader.NumberOfSections; s++, sec++) {
    if (!(sec->Characteristics & IMAGE_SCN_MEM_EXECUTE)) continue;
    const uint8_t* a = reinterpret_cast<const uint8_t*>(g_base + sec->VirtualAddress);
    uint64_t len = sec->Misc.VirtualSize;
    if (len < static_cast<uint64_t>(n)) continue;
    for (uint64_t i = 0; i + n <= len; i++) {
      int k = 0;
      while (k < n && (p[k].any || a[i + k] == p[k].v)) k++;
      if (k == n) return reinterpret_cast<uint64_t>(a + i);
    }
  }
  return 0;
}

// Windows patterns from the ETS2LA plugin (src/patterns.win32.hpp)
static const char* PAT_BASE_CTRL = "48 8b ? ? ? ? ? 48 8b ? 48 8b ? 48 8b 80"; // +3: rip-relative pointer to base_ctrl
static const char* PAT_GPS_MANAGER = "48 8d 88 ? ? ? ? 48 85 c9 74 ? 48 8b 01 48 8d 54"; // +3: u32 offset of gps_manager

static bool findPatterns() {
  g_base = reinterpret_cast<uint64_t>(GetModuleHandleW(nullptr));
  if (!g_base) return false;
  auto dos = reinterpret_cast<IMAGE_DOS_HEADER*>(g_base);
  g_size = reinterpret_cast<IMAGE_NT_HEADERS64*>(g_base + dos->e_lfanew)->OptionalHeader.SizeOfImage;

  uint64_t a = scan(PAT_BASE_CTRL);
  if (!a) { logf(SCS_LOG_TYPE_warning, "base_ctrl pattern not found"); return false; }
  g_baseCtrlPtrAddr = a + 3 + *reinterpret_cast<int32_t*>(a + 3) + 4;

  uint64_t b = scan(PAT_GPS_MANAGER);
  if (!b) { logf(SCS_LOG_TYPE_warning, "gps_manager pattern not found"); return false; }
  g_gpsOffset = *reinterpret_cast<uint32_t*>(b + 3);
  if (g_gpsOffset == 0 || g_gpsOffset > 0x100000) { logf(SCS_LOG_TYPE_warning, "gps_manager offset looks wrong (%x)", g_gpsOffset); return false; }
  logf(SCS_LOG_TYPE_message, "found base_ctrl @ +%llx, gps_manager offset %x",
       static_cast<unsigned long long>(g_baseCtrlPtrAddr - g_base), g_gpsOffset);
  return true;
}

// ------------------------------------------------------------------ game structures (Windows, game 1.5x/1.6x)
// unit_t vtable slot 5 = get_unit_descriptor(); descriptor +0 = const char** class name
// gps_manager_t: +0x08 simple_route_source_t; simple_route_source_t +0x20 route_task_t*
// route_task_t: +0x50 array_dyn_t<physical_route_item_t> (+0x08 data, +0x10 size)
// physical_route_item_t (0x20): +0x00 node_item_t*, +0x14 total_distance_till_end
// node_item_t: +0x00 int3 coords (x,y,z in 1/256 m), +0x30 uid
static const uint64_t OFF_ROUTE_TASK = 0x08 + 0x20;
static const uint64_t OFF_PHYS_ITEMS = 0x50;
static const uint64_t PHYS_ITEM_SIZE = 0x20;

typedef void* (*get_desc_fn)(void*);

static bool isGameCtrl(uint64_t bc) {
  uint64_t vtbl, fn;
  if (!rd(bc, vtbl) || !rd(vtbl + 5 * 8, fn)) return false;
#ifndef RIGNAV_LINUX_TEST
  if (fn < g_base || fn >= g_base + g_size) return false; // must point into the game's code
#endif
  uint64_t desc = reinterpret_cast<uint64_t>(reinterpret_cast<get_desc_fn>(fn)(reinterpret_cast<void*>(bc)));
  if (!desc) return false;
  if (g_gameCtrlDesc) return desc == g_gameCtrlDesc;
  uint64_t pname, name;
  if (!rd(desc, pname) || !rd(pname, name) || !readable(name, 10)) return false;
  if (strcmp(reinterpret_cast<const char*>(name), "game_ctrl") == 0) { g_gameCtrlDesc = desc; return true; }
  return false;
}

static bool dbgBlock(uint32_t& at, uint32_t tag, uint64_t addr, uint32_t len) {
  if (!g_dbg || !readable(addr, len) || at + 16 + len > DBG_SIZE) return false;
  char* p = reinterpret_cast<char*>(g_dbg) + at;
  memcpy(p, &tag, 4); memcpy(p + 4, &len, 4); memcpy(p + 8, &addr, 8); memcpy(p + 16, reinterpret_cast<void*>(addr), len);
  at += 16 + len; return true;
}
// pointers inside a dumped block that lead to readable memory outside the game's code: dump 0x100 bytes behind each
static void dbgChildren(uint32_t& at, uint32_t tag, uint64_t addr, uint32_t len, int max) {
  int n = 0;
  for (uint32_t o = 0; o + 8 <= len && n < max; o += 8) {
    uint64_t q = 0; if (!rd(addr + o, q)) continue;
    if (q < 0x10000 || (q & 7) || (q >= g_base && q < g_base + g_size)) continue;
    if (dbgBlock(at, tag, q, 0x100)) n++;
  }
}
static uint32_t g_dbgTick = 0;
static void dbgDump(uint64_t gps, uint64_t rt, uint64_t data, uint64_t size, bool items) {
  if (!g_dbg) return;
  if (!items && (++g_dbgTick % 6)) return; // structs about every 3 s
  g_dbg->seq++; MemoryBarrier();
  uint32_t at = sizeof(DbgHeader);
  dbgBlock(at, 1, gps, 0x400); dbgChildren(at, 4, gps, 0x400, 96);
  if (rt) {
    dbgBlock(at, 2, rt, 0x400);
    // one level further from the route task: what its pointers point to, and what those point to (arrays of pins)
    for (uint32_t o = 0; o + 8 <= 0x400; o += 8) {
      uint64_t q = 0; if (!rd(rt + o, q) || q < 0x10000 || (q & 7) || (q >= g_base && q < g_base + g_size)) continue;
      if (dbgBlock(at, 5, q, 0x100)) dbgChildren(at, 7, q, 0x100, 8);
    }
  }
  if (items && data && size) { uint32_t len = static_cast<uint32_t>((size > 16000 ? 16000 : size) * PHYS_ITEM_SIZE); dbgBlock(at, 6, data, len); }
  g_dbg->used = at; g_dbg->dumps++; g_dbg->frame = g_frame; g_dbg->base = g_base;
  MemoryBarrier(); g_dbg->seq++;
}

static void beginWrite() { g_hdr->seq++; MemoryBarrier(); }
static void endWrite() { MemoryBarrier(); g_hdr->seq++; }
static void setStatus(uint32_t st) {
  if (g_hdr->status == st && st != STATUS_ROUTE) return;
  beginWrite();
  g_hdr->status = st;
  if (st != STATUS_ROUTE) { g_hdr->count = 0; g_hdr->total = 0; memset(g_sig, 0, sizeof g_sig); }
  endWrite();
}

static void update() {
  g_okLo = g_okHi = 0; // memory can be freed between updates: re-check regions each time
  uint64_t bc = 0;
  if (!rd(g_baseCtrlPtrAddr, bc) || !bc || !isGameCtrl(bc)) { setStatus(STATUS_NOT_DRIVING); return; }
  uint64_t gps = bc + g_gpsOffset;
  uint64_t rt = 0;
  if (!rd(gps + OFF_ROUTE_TASK, rt) || !rt) { setStatus(STATUS_NO_ROUTE); return; }
  uint64_t data = 0, size = 0;
  if (!rd(rt + OFF_PHYS_ITEMS + 0x08, data) || !rd(rt + OFF_PHYS_ITEMS + 0x10, size)) { setStatus(STATUS_NO_ROUTE); return; }
  if (!data || size == 0 || size > 200000) { setStatus(STATUS_NO_ROUTE); return; }

  // only rewrite when the route changed
  uint64_t firstNode = 0, lastNode = 0; float firstD = 0;
  rd(data, firstNode); rd(data + (size - 1) * PHYS_ITEM_SIZE, lastNode); rd(data + 0x14, firstD);
  uint64_t sig[5] = {rt, data, size, firstNode ^ lastNode, static_cast<uint64_t>(firstD * 10)};
  const bool same = g_hdr->status == STATUS_ROUTE && memcmp(sig, g_sig, sizeof sig) == 0;
  dbgDump(gps, rt, data, size, !same);
  if (same) return;

  uint32_t n = 0;
  beginWrite();
  for (uint64_t i = 0; i < size && n < MAX_ITEMS; i++) {
    uint64_t it = data + i * PHYS_ITEM_SIZE, node = 0;
    float dist = 0;
    if (!rd(it, node) || !node || !rd(it + 0x14, dist)) continue;
    int32_t c[3]; uint64_t uid = 0;
    if (!rd(node, c) || !rd(node + 0x30, uid)) continue;
    RouteItem& o = g_items[n++];
    o.uid = uid;
    o.x = c[0] / 256.0f; o.y = c[1] / 256.0f; o.z = c[2] / 256.0f;
    o.distToEnd = dist;
  }
  g_hdr->count = n;
  g_hdr->total = static_cast<uint32_t>(size);
  g_hdr->status = n ? STATUS_ROUTE : STATUS_NO_ROUTE;
  g_hdr->updates++;
  endWrite();
  memcpy(g_sig, sig, sizeof sig);
}

SCSAPI_VOID on_frame_end(const scs_event_t, const void* const, const scs_context_t) {
  if (!g_hdr || g_hdr->status == STATUS_UNSUPPORTED) return;
  if (++g_frame % 30) return; // about twice a second
  update();
}

// ------------------------------------------------------------------ plugin entry points
RIGNAV_EXPORT SCSAPI_RESULT scs_telemetry_init(const scs_u32_t version, const scs_telemetry_init_params_t* const params) {
  if (version != SCS_TELEMETRY_VERSION_1_00 && version != SCS_TELEMETRY_VERSION_1_01) return SCS_RESULT_unsupported;
  auto* p = static_cast<const scs_telemetry_init_params_v100_t*>(params);
  g_log = p->common.log;

  g_map = CreateFileMappingW(INVALID_HANDLE_VALUE, nullptr, PAGE_READWRITE, 0, MAP_SIZE, L"Local\\RigNavRoute");
  if (!g_map) { logf(SCS_LOG_TYPE_error, "could not create shared memory"); return SCS_RESULT_generic_error; }
  void* v = MapViewOfFile(g_map, FILE_MAP_ALL_ACCESS, 0, 0, MAP_SIZE);
  if (!v) { CloseHandle(g_map); g_map = nullptr; return SCS_RESULT_generic_error; }
  memset(v, 0, MAP_SIZE);
  g_hdr = static_cast<RouteHeader*>(v);
  g_items = reinterpret_cast<RouteItem*>(static_cast<char*>(v) + sizeof(RouteHeader));
  g_hdr->magic = ROUTE_MAGIC;
  g_hdr->version = ROUTE_VERSION;
  snprintf(g_hdr->game, sizeof g_hdr->game, "%s", p->common.game_name ? p->common.game_name : "");

  g_dbgMap = CreateFileMappingW(INVALID_HANDLE_VALUE, nullptr, PAGE_READWRITE, 0, DBG_SIZE, L"Local\\RigNavRouteDbg");
  if (g_dbgMap) { void* dv = MapViewOfFile(g_dbgMap, FILE_MAP_ALL_ACCESS, 0, 0, DBG_SIZE); if (dv) { memset(dv, 0, sizeof(DbgHeader)); g_dbg = static_cast<DbgHeader*>(dv); g_dbg->magic = DBG_MAGIC; g_dbg->version = 1; } }

  if (!findPatterns()) {
    g_hdr->status = STATUS_UNSUPPORTED;
    logf(SCS_LOG_TYPE_warning, "this game version is not supported yet - RigNav will plan its own routes");
  } else {
    g_hdr->status = STATUS_NOT_DRIVING;
    logf(SCS_LOG_TYPE_message, "ready (%s)", g_hdr->game);
  }
  if (p->register_for_event(SCS_TELEMETRY_EVENT_frame_end, on_frame_end, nullptr) != SCS_RESULT_ok) {
    logf(SCS_LOG_TYPE_error, "could not register for frame_end");
    return SCS_RESULT_generic_error;
  }
  return SCS_RESULT_ok;
}

RIGNAV_EXPORT SCSAPI_VOID scs_telemetry_shutdown(void) {
  if (g_hdr) { g_hdr->status = STATUS_STARTING; UnmapViewOfFile(g_hdr); }
  if (g_map) CloseHandle(g_map);
  if (g_dbg) UnmapViewOfFile(g_dbg); if (g_dbgMap) CloseHandle(g_dbgMap); g_dbg = nullptr; g_dbgMap = nullptr;
  g_hdr = nullptr; g_items = nullptr; g_map = nullptr; g_log = nullptr;
}

BOOL WINAPI DllMain(HINSTANCE, DWORD, LPVOID) { return TRUE; }
