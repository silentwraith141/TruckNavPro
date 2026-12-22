// Runs the plugin against a made-up game: node table, units and pointers in a memory image (Linux).
// g++ -O1 -w -I. -Isdk test/test_money.cpp -o /tmp/t && /tmp/t 16 && /tmp/t 24 && /tmp/t 16 x
#define RIGNAV_LINUX_TEST
#include "winshim.h"
std::map<uint64_t, uint64_t> g_regions; uint8_t* g_image; uint8_t g_shared[2000000];
#include "../rignav_gps.cpp"
#include <cassert>
static int bad = 0; static void ok(bool c, const char* m) { printf("%s %s\n", c ? "ok  " : "FAIL", m); if (!c) bad++; }
static uint8_t* I; static uint64_t A(uint32_t rva) { return (uint64_t)(I + rva); } static void q(uint32_t rva, uint64_t v) { memcpy(I + rva, &v, 8); }
static uint32_t code = 0x1800, str = 0x8000, dat = 0x10000;
static uint64_t S(const char* s) { uint32_t a = str; strcpy((char*)I + a, s); str += strlen(s) + 1; return A(a); }
struct Cls { uint64_t desc, vt; };
static Cls cls(const char* name, int how = 0) { uint32_t d = dat; dat += 0x40; uint32_t pn = dat; dat += 8; q(pn, S(name)); q(d, A(pn)); uint32_t f = code; code += 16; int32_t rel;
  if (how == 1) { uint32_t p = dat; dat += 8; q(p, A(d)); rel = p - (f + 7); uint8_t c[8] = {0x48, 0x8B, 5, 0, 0, 0, 0, 0xC3}; memcpy(c + 3, &rel, 4); memcpy(I + f, c, 8); }
  else if (how == 2) { uint32_t g = code; code += 16; rel = g - (f + 5); I[f] = 0xE9; memcpy(I + f + 1, &rel, 4); rel = d - (g + 7); uint8_t c[8] = {0x48, 0x8D, 5, 0, 0, 0, 0, 0xC3}; memcpy(c + 3, &rel, 4); memcpy(I + g, c, 8); }
  else { rel = d - (f + 7); uint8_t c[8] = {0x48, 0x8D, 5, 0, 0, 0, 0, 0xC3}; memcpy(c + 3, &rel, 4); memcpy(I + f, c, 8); }
  uint32_t v = dat; dat += 0x80; for (int i = 0; i < 16; i++) q(v + 8 * i, A(f)); return {A(d), A(v)}; }
static void row(uint64_t desc, uint64_t off, uint64_t ty, const char* n) { q(dat, desc); q(dat + 8, off); q(dat + 16, ty); q(dat + 32, S(n)); dat += 40; }
static uint64_t* unit(Cls c, size_t n = 0x100) { uint64_t* u = (uint64_t*)aligned_alloc(4096, (n + 4095) & ~4095ull); memset(u, 0, n); g_regions[(uint64_t)u] = (n + 4095) & ~4095ull; u[0] = c.vt; return u; }
static void logit(const scs_log_type_t, const scs_string_t s) { printf("     log: %s\n", s); }
static scs_result_t reg(const scs_event_t, const scs_telemetry_event_callback_t, const scs_context_t) { return 0; }
static void run(int n) { for (int i = 0; i < n * 30; i++) on_frame_end(0, 0, 0); }
int main(int argc, char** argv) {
  int moneyOff = argc > 1 ? atoi(argv[1]) : 0x10; bool table = argc < 3; int how = argc > 1 && moneyOff == 0x18 ? 1 : 0; const size_t N = 0x40000; I = g_image = (uint8_t*)mmap(0, N, 7, MAP_PRIVATE | MAP_ANONYMOUS, -1, 0); g_regions[A(0)] = N;
  auto dos = (IMAGE_DOS_HEADER*)I; dos->e_lfanew = 0x80; auto nt = (IMAGE_NT_HEADERS64*)(I + 0x80); nt->FileHeader.NumberOfSections = 2; nt->FileHeader.SizeOfOptionalHeader = 240; nt->OptionalHeader.SizeOfImage = N; auto s = IMAGE_FIRST_SECTION(nt); s[0].VirtualAddress = 0x1000; s[0].Misc.VirtualSize = 0x4000; s[0].Characteristics = IMAGE_SCN_MEM_EXECUTE; s[1].VirtualAddress = 0x8000; s[1].Misc.VirtualSize = 0x30000;
  uint8_t p1[] = {0x48,0x8b,5,0,0,0,0,0x48,0x8b,1,0x48,0x8b,1,0x48,0x8b,0x80}; int32_t rel = 0x9000 - (0x1000 + 7); // the pointer to game_ctrl at 0x9000 (kept free)
  str = 0x9100; memcpy(p1 + 3, &rel, 4); memcpy(I + 0x1000, p1, sizeof p1); uint8_t p2[] = {0x48,0x8d,0x88,0,0x30,0,0,0x48,0x85,0xc9,0x74,1,0x48,0x8b,1,0x48,0x8d,0x54}; memcpy(I + 0x1100, p2, sizeof p2);
  Cls gc = cls("game_ctrl"), bank = cls("bank", how), eco = cls("economy", how ? 2 : 0), other = cls("map_data"), tp = cls("transport_data"); (void)tp;
  if (table) { row(tp.desc, 0x18, 0x31, "money_account_old"); row(tp.desc, 0x20, 0x31, "money_account"); row(tp.desc, 0x28, 5, "something"); /* the same name in another class */ row(bank.desc, moneyOff, 0x31, "money_account"); row(bank.desc, moneyOff + 8, 0x31, "coinsurance_fixed"); } S("money_account");
  uint64_t* G = unit(gc, 0x6000); q(0x9000, (uint64_t)G); for (int i = 0; i < 300; i++) G[20 + i] = i % 3 ? (uint64_t)unit(other) : 0xdeadbeef00ull + i; uint64_t* E = unit(eco, 0x800), *B = unit(bank); G[900] = (uint64_t)E; E[1] = 7; E[3] = (uint64_t)B; int64_t* M = (int64_t*)((char*)B + moneyOff); *M = 123456;
  scs_telemetry_init_params_v100_t pr; memset(&pr, 0, sizeof pr); pr.common.game_name = "Test"; pr.common.log = logit; pr.register_for_event = reg; ok(scs_telemetry_init(SCS_TELEMETRY_VERSION_1_00, &pr) == SCS_RESULT_ok, "starts"); RouteHeader* h = (RouteHeader*)g_shared;
  if (!table) { run(200); ok(!h->moneyOk, "a game without that table: no balance, no trouble"); ok(h->status != STATUS_UNSUPPORTED, "and the route still works"); return bad; }
  run(40); ok(h->moneyOk == 1 && h->money == 123456, "the balance is found"); ok(offsetof(RouteHeader, money) == 116 && offsetof(RouteHeader, moneyOk) == 124, "where the reader expects it");
  *M = 98765; run(1); ok(h->moneyOk && h->money == 98765, "it follows within half a second"); *M = -2500; run(1); ok(h->money == -2500, "in the red too");
  uint64_t* B2 = unit(bank); *(int64_t*)((char*)B2 + moneyOff) = 777; E[3] = (uint64_t)B2; run(1); ok(h->moneyOk && h->money == 777, "another profile's bank");
  E[3] = 0; run(3); ok(!h->moneyOk, "no bank (loading): nothing is shown"); E[3] = (uint64_t)B; *M = 5; run(80); ok(h->moneyOk && h->money == 5, "and it's found again");
  q(0x9000, 0); run(1); ok(!h->moneyOk, "back in the menu: nothing"); g_regions.erase((uint64_t)E); q(0x9000, (uint64_t)G); run(60); ok(!h->moneyOk, "memory that's gone is not touched"); return bad; }
