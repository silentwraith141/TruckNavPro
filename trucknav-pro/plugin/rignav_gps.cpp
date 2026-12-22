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
  // 2.13.8: what the route advisor shows, updated twice a second without changing seq (the route itself didn't change).
  // next* = to the next pin (waypoint) you set in the game, or the same as total* when there is none. nextOk = 1 when
  // the values passed their checks (they come from fixed spots in the gps manager that a game update can move).
  float totalDist;            // 96  metres (game distance) to the end of the route
  float totalTime;            // 100 seconds (game time)
  float nextDist;             // 104 metres to the next pin
  float nextTime;             // 108 seconds
  uint32_t nextOk;            // 112
  // 2.19.0: the bank balance, straight from the game's own bank unit. moneyOk = 1 while it's being read.
  int64_t money;              // 116
  uint32_t moneyOk;           // 124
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
// gps_manager_t (ATS 1.62, found from a test drive with a pin, 2.13.8): +0x284 float distance to the end of the route,
// +0x288 time to the end, +0x28C distance to the next waypoint (pin), +0x290 time to it. With no pin, next == end.
static const uint64_t OFF_ADV_TOTAL_D = 0x284, OFF_ADV_TOTAL_T = 0x288, OFF_ADV_NEXT_D = 0x28C, OFF_ADV_NEXT_T = 0x290;
static bool sane(float v, float max) { return v == v && v >= 0 && v <= max; }
static void updateAdvisor(uint64_t gps, float firstD) {
  float td = 0, tt = 0, nd = 0, nt = 0;
  bool ok = rd(gps + OFF_ADV_TOTAL_D, td) && rd(gps + OFF_ADV_TOTAL_T, tt) && rd(gps + OFF_ADV_NEXT_D, nd) && rd(gps + OFF_ADV_NEXT_T, nt)
    && sane(td, 1e8f) && sane(tt, 1e7f) && sane(nd, td + 1.0f) && sane(nt, tt + 1.0f)
    && td > 0 && (firstD <= 0 || (td > firstD * 0.8f && td < firstD * 1.2f + 2000.0f)); // the end distance matches the route's
  g_hdr->totalDist = ok ? td : 0; g_hdr->totalTime = ok ? tt : 0; g_hdr->nextDist = ok ? nd : 0; g_hdr->nextTime = ok ? nt : 0;
  MemoryBarrier(); g_hdr->nextOk = ok ? 1 : 0;
}

// ------------------------------------------------------------------ the bank balance (2.19.0)
// The game keeps a table of every unit class with its values' names, which it uses to load and save games:
//   { class descriptor*, offset (u64), type (u64), extra (u64), name (const char*) }      40 bytes each
// So the balance is found by name ("money_account", type 0x31 = whole number of 64 bits) and where it sits is read from
// the table, not guessed: a game update may move it. The units: economy -> bank -> money_account. The economy is found
// from game_ctrl by looking for a pointer to a unit of that class. A unit's class comes from its vtable slot 5, whose code
// just returns the descriptor's address; that code is read here, not run.
static uint64_t g_econDesc = 0, g_bankDesc = 0, g_econSlot = 0;
static uint32_t g_moneyOff = 0, g_bankOff = 0;
static bool g_moneyFound = false;

struct Range { uint64_t lo, hi; bool exec; };
static Range g_sec[24]; static int g_nsec = 0;
static void sections() {
  auto dos = reinterpret_cast<IMAGE_DOS_HEADER*>(g_base); auto nt = reinterpret_cast<IMAGE_NT_HEADERS64*>(g_base + dos->e_lfanew); auto sec = IMAGE_FIRST_SECTION(nt);
  g_nsec = 0; for (int s = 0; s < nt->FileHeader.NumberOfSections && g_nsec < 24; s++, sec++) g_sec[g_nsec++] = {g_base + sec->VirtualAddress, g_base + sec->VirtualAddress + sec->Misc.VirtualSize, (sec->Characteristics & IMAGE_SCN_MEM_EXECUTE) != 0};
}
static bool inImage(uint64_t p, bool exec) { for (int i = 0; i < g_nsec; i++) if (p >= g_sec[i].lo && p < g_sec[i].hi) return !exec || g_sec[i].exec; return false; }

// the table row of a value called `name` whose type is `type`; its neighbour `next` must follow, so it's the right class
static uint64_t findRow(const char* name, uint64_t type, const char* next) {
  size_t nl = strlen(name) + 1; uint64_t str[8]; int ns = 0;
  for (int s = 0; s < g_nsec; s++) { if (g_sec[s].exec) continue;
    for (uint64_t p = g_sec[s].lo; p + nl <= g_sec[s].hi && ns < 8; ) {
      if (!readable(p, 1)) { p = (p | 0xfff) + 1; continue; }
      uint64_t end = g_okHi < g_sec[s].hi ? g_okHi : g_sec[s].hi; if (end < p + nl) { p = end; continue; }
      const char* q = static_cast<const char*>(memchr(reinterpret_cast<void*>(p), name[0], end - nl + 1 - p)); if (!q) { p = end; continue; }
      uint64_t a = reinterpret_cast<uint64_t>(q); if (memcmp(q, name, nl) == 0 && (a == g_sec[s].lo || q[-1] == 0)) str[ns++] = a; p = a + 1; } }
  for (int s = 0; s < g_nsec; s++) { if (g_sec[s].exec) continue;
    for (uint64_t p = (g_sec[s].lo + 7) & ~7ull; p + 8 <= g_sec[s].hi; p += 8) {
      if (!(p >= g_okLo && p + 8 <= g_okHi) && !readable(p, 8)) { p = ((p | 0xfff) + 1) - 8; continue; }
      uint64_t v = *reinterpret_cast<uint64_t*>(p); bool hit = false; for (int i = 0; i < ns; i++) hit |= v == str[i]; if (!hit) continue;
      uint64_t row = p - 0x20, off, ty, desc, nx; if (!rd(row, desc) || !rd(row + 8, off) || !rd(row + 16, ty) || ty != type || off < 8 || off > 0x4000 || !inImage(desc, false)) continue;
      if (next) { char b[40] = {0}; size_t k = strlen(next) + 1; if (!rd(row + 0x28 + 0x20, nx) || k > sizeof b || !readable(nx, k)) continue; memcpy(b, reinterpret_cast<void*>(nx), k); if (memcmp(b, next, k)) continue; }
      return row; } }
  return 0;
}
static uint64_t classOf(uint64_t obj) {
  uint64_t vt, fn; if ((obj & 7) || !rd(obj, vt) || (vt & 7) || !inImage(vt, false) || !rd(vt + 5 * 8, fn) || !inImage(fn, true)) return 0;
  uint8_t c[8]; int32_t rel; if (!rd(fn, c)) return 0;
  if (c[0] == 0xE9) { memcpy(&rel, c + 1, 4); fn += 5 + rel; if (!inImage(fn, true) || !rd(fn, c)) return 0; }
  if (c[0] != 0x48 || (c[1] != 0x8D && c[1] != 0x8B) || c[2] != 0x05 || c[7] != 0xC3) return 0; // lea / mov rax, [rip + rel]; ret
  memcpy(&rel, c + 3, 4); uint64_t a = fn + 7 + rel; if (c[1] == 0x8B && !rd(a, a)) return 0; return a;
}
static bool named(uint64_t desc, const char* name) { // the descriptor's first value points to the class's name
  uint64_t pn, n; size_t k = strlen(name) + 1; return desc && rd(desc, pn) && rd(pn, n) && readable(n, k) && memcmp(reinterpret_cast<void*>(n), name, k) == 0;
}
static bool isBank(uint64_t obj) { uint64_t c = classOf(obj); if (!c) return false; if (c == g_bankDesc) return true; if (!g_bankDesc && named(c, "bank")) { g_bankDesc = c; return true; } return false; }
static void findMoney() {
  sections(); uint64_t m = findRow("money_account", 0x31, "coinsurance_fixed"); if (!m) { logf(SCS_LOG_TYPE_message, "bank balance: not found in this game version"); return; }
  uint64_t off; rd(m + 8, off); g_moneyOff = static_cast<uint32_t>(off);
  g_moneyFound = true; logf(SCS_LOG_TYPE_message, "bank balance: found (offset %x)", g_moneyOff);
}
// looks through game_ctrl's pointers, and one step further, a little at a time so no frame is held up
static uint64_t g_look[3000]; static int g_nlook = 0, g_ilook = 0; static uint32_t g_rest = 0; static uint64_t g_lookFrom = 0;
static bool isBankOf(uint64_t eco, uint32_t& off) { // the economy's pointer to the bank is among its first values
  for (uint32_t o = 8; o < 0x400; o += 8) { uint64_t b; if (rd(eco + o, b) && b > 0x10000 && isBank(b)) { off = o; return true; } } return false;
}
static void lookFrom(uint64_t bc) {
  if (g_lookFrom != bc) { g_lookFrom = bc; g_nlook = 0; g_ilook = 0; g_rest = 0; }
  if (g_rest) { g_rest--; return; }
  if (!g_nlook) { for (uint32_t o = 8; o < 0x5000 && g_nlook < 3000; o += 8) { uint64_t p; if (!rd(bc + o, p)) break; if (p > 0x10000 && classOf(p)) g_look[g_nlook++] = bc + o; } g_ilook = 0; }
  for (int k = 0; k < 40 && g_ilook < g_nlook; k++, g_ilook++) { uint64_t p; uint32_t off; if (!rd(g_look[g_ilook], p)) continue; uint64_t c = classOf(p); if (!c) continue;
    if (isBank(p)) { g_econSlot = 0; g_bankOff = 0; g_econDesc = c; g_econSlot = g_look[g_ilook]; return; } // straight to the bank
    if (isBankOf(p, off)) { g_econSlot = g_look[g_ilook]; g_bankOff = off; g_econDesc = c; logf(SCS_LOG_TYPE_message, "bank balance: reading it"); return; } }
  if (g_ilook >= g_nlook) { g_nlook = 0; g_rest = 20; } // nothing yet: again in about 10 seconds
}
static void updateMoney(uint64_t bc) {
  if (!g_moneyFound) return; bool ok = false; int64_t v = 0;
  if (g_econSlot && g_lookFrom == bc) { // walk the whole way each time: another profile has another bank
    uint64_t e, b = 0; if (rd(g_econSlot, e) && classOf(e) == g_econDesc) { b = e; if (g_bankOff && !(rd(e + g_bankOff, b) && isBank(b))) b = 0; }
    ok = b && rd(b + g_moneyOff, v) && v > -100000000000ll && v < 1000000000000ll; if (!ok) g_econSlot = 0;
  } else { g_econSlot = 0; lookFrom(bc); }
  if (!ok) { g_hdr->moneyOk = 0; return; }
  if (g_hdr->moneyOk && g_hdr->money == v) return;
  g_hdr->moneyOk = 0; MemoryBarrier(); g_hdr->money = v; MemoryBarrier(); g_hdr->moneyOk = 1;
}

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

static void beginWrite() { g_hdr->seq++; MemoryBarrier(); }
static void endWrite() { MemoryBarrier(); g_hdr->seq++; }
static void setStatus(uint32_t st) {
  if (g_hdr->status == st && st != STATUS_ROUTE) return;
  beginWrite();
  g_hdr->status = st;
  if (st != STATUS_ROUTE) { g_hdr->count = 0; g_hdr->total = 0; g_hdr->nextOk = 0; memset(g_sig, 0, sizeof g_sig); }
  endWrite();
}

static void update() {
  g_okLo = g_okHi = 0; // memory can be freed between updates: re-check regions each time
  uint64_t bc = 0;
  if (!rd(g_baseCtrlPtrAddr, bc) || !bc || !isGameCtrl(bc)) { g_hdr->moneyOk = 0; setStatus(STATUS_NOT_DRIVING); return; }
  updateMoney(bc);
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
  updateAdvisor(gps, firstD);
  if (g_hdr->status == STATUS_ROUTE && memcmp(sig, g_sig, sizeof sig) == 0) return;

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

  if (!findPatterns()) {
    g_hdr->status = STATUS_UNSUPPORTED;
    logf(SCS_LOG_TYPE_warning, "this game version is not supported yet - RigNav will plan its own routes");
  } else {
    g_hdr->status = STATUS_NOT_DRIVING;
    logf(SCS_LOG_TYPE_message, "ready (%s)", g_hdr->game);
    findMoney();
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
  g_hdr = nullptr; g_items = nullptr; g_map = nullptr; g_log = nullptr;
}

BOOL WINAPI DllMain(HINSTANCE, DWORD, LPVOID) { return TRUE; }
