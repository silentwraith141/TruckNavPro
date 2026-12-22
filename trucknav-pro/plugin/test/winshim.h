#pragma once
#include <cstdint>
#include <cstdlib>
#include <cstring>
#include <cwchar>
#include <map>
#include <sys/mman.h>
typedef uint32_t DWORD; typedef void* HANDLE; typedef void* LPVOID; typedef void* HINSTANCE; typedef int BOOL; typedef uint8_t BYTE;
#define TRUE 1
#define WINAPI
#define __declspec(x)
#define __cdecl
#define __stdcall
#define MEM_COMMIT 0x1000
#define PAGE_NOACCESS 1
#define PAGE_READONLY 2
#define PAGE_READWRITE 4
#define PAGE_WRITECOPY 8
#define PAGE_EXECUTE_READ 0x20
#define PAGE_EXECUTE_READWRITE 0x40
#define PAGE_EXECUTE_WRITECOPY 0x80
#define PAGE_GUARD 0x100
#define FILE_MAP_ALL_ACCESS 0xf001f
#define INVALID_HANDLE_VALUE ((HANDLE)-1)
#define IMAGE_SCN_MEM_EXECUTE 0x20000000
#define MemoryBarrier() __sync_synchronize()
struct MEMORY_BASIC_INFORMATION { void* BaseAddress; size_t RegionSize; DWORD State, Protect; };
extern std::map<uint64_t, uint64_t> g_regions; extern uint8_t* g_image;
inline size_t VirtualQuery(const void* q, MEMORY_BASIC_INFORMATION* m, size_t) { uint64_t p = (uint64_t)q; for (auto& r : g_regions) if (p >= r.first && p < r.first + r.second) { *m = {(void*)r.first, r.second, MEM_COMMIT, PAGE_READWRITE}; return 1; } *m = {(void*)(p & ~4095ull), 4096, 0, PAGE_NOACCESS}; return 1; }
struct IMAGE_DOS_HEADER { uint8_t p[60]; int32_t e_lfanew; };
struct IMAGE_FILE_HEADER { uint16_t Machine, NumberOfSections; uint32_t a, b, c; uint16_t SizeOfOptionalHeader, Characteristics; };
struct IMAGE_OPTIONAL_HEADER64 { uint8_t p[56]; uint32_t SizeOfImage; uint8_t q[180]; };
struct IMAGE_NT_HEADERS64 { uint32_t Signature; IMAGE_FILE_HEADER FileHeader; IMAGE_OPTIONAL_HEADER64 OptionalHeader; };
struct IMAGE_SECTION_HEADER { uint8_t Name[8]; union { uint32_t VirtualSize; } Misc; uint32_t VirtualAddress; uint8_t q[20]; uint32_t Characteristics; };
#define IMAGE_FIRST_SECTION(nt) ((IMAGE_SECTION_HEADER*)((uint8_t*)&(nt)->OptionalHeader + (nt)->FileHeader.SizeOfOptionalHeader))
inline void* GetModuleHandleW(void*) { return g_image; }
extern uint8_t g_shared[];
inline HANDLE CreateFileMappingW(HANDLE, void*, DWORD, DWORD, DWORD, const wchar_t*) { return g_shared; }
inline void* MapViewOfFile(HANDLE, DWORD, DWORD, DWORD, size_t) { return g_shared; }
inline void UnmapViewOfFile(void*) {} inline void CloseHandle(HANDLE) {}
