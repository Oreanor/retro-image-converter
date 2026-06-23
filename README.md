# Retro Image Converter

*[Русская версия](README.ru.md)*

A converter that turns images into formats constrained by the limitations of
retro game consoles. Supported targets: **ZX Spectrum**, **Famicom / NES**,
**Sega Master System**, **Sega Mega Drive / Genesis** and **Super Nintendo / SFC**;
the architecture is designed to make adding new platforms easy.

Each platform has a **"Full screen"** button that sets the native resolution:
ZX 256×192 (32×24), NES 256×240 (32×30), SNES 256×224 (32×28).

The idea and the conversion algorithm come from [img2spec](https://github.com/jarikomppa/img2spec)
by Jari Komppa (C++/ImGui), but rewritten in React/TypeScript and running entirely in the browser.

## Running

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # production build into dist/
```

## How it works (pipeline)

```
source → scale to the device's internal resolution (256×192 for ZX)
       → float-RGB buffer (0..1)
       → stack of modifiers (applied in order, mutate the buffer)
       → Device.convert() — quantization under the platform's constraints
       → preview (RGBA) + export (.png/.scr/.h/.asm)
```

Everything is computed on the fly: move a slider and the preview updates.

### ZX Spectrum constraints that are reproduced

- 15-colour palette (8 base + 8 bright, black is shared);
- "attribute clash": each 8×8 cell (or 8×4 / 8×2 / 8×1) allows only 2 colours
  (ink + paper) plus a shared bright flag.

The colour codes in the attributes match the real hardware (in the original, R and B
were swapped, which caused `.scr` files to load with incorrect red/blue — fixed here).
A standard `.scr` is exported as exactly 6912 bytes (6144 bitmap + 768 attributes).

## Code structure

```
src/
  core/
    types.ts              types: FloatImage, Device, ModifierDef, ...
    color.ts              colour utilities
    image.ts              image loading and scaling
    pipeline.ts           runs the modifier stack + Device.convert
    export.ts             downloads png/scr/h/asm
    devices/
      zxSpectrum.ts       ZX device (palette, attribute clash, modes)
      nes.ts              Famicom/NES device (64 colours, 4 sub-palettes,
                          k-means palette optimization, 16×16 attribute)
      snes.ts             SNES/SFC device (RGB555, palette per 8×8 tile,
                          2/4/8bpp, median-cut + k-means)
      sega.ts             Master System (RGB222, 2 palettes) and
                          Mega Drive/Genesis (RGB333, 4 palettes)
      paletteQuant.ts     shared engine: median-cut + k-means per tile
                          (used by SNES and Sega)
      index.ts            device registry
    modifiers/
      index.ts            modifiers: brightness/contrast, levels, gamma,
                          RGB, HSV, blur, noise, ordered dithering,
                          error diffusion
  components/             React UI (drop, preview, panels, controls)
  store.ts                state (zustand)
  App.tsx                 wiring pipeline ↔ UI
```

## How to add a new platform (e.g. Famicom)

Just implement the `Device` interface (`src/core/types.ts`) and register it in
`src/core/devices/index.ts`. The modifiers and the entire UI are reused automatically.

What a `Device` needs:
- `resolution(opts)` — internal working resolution;
- `convert(img, opts)` — quantize float-RGB → preview + export data;
- `estimate(r,g,b)` — nearest displayable colour (needed by error-diffusion dithering);
- `options` / `defaults` / `exportFormats` — UI and formats.

## Famicom / NES

The NES constraint model (background layer):

- master palette of 64 colours (fixed PPU palette);
- 1 shared background colour (backdrop) + 4 sub-palettes of 3 colours each;
- the sub-palette is chosen per 16×16 block (attribute table);
- inside an 8×8 tile a pixel = 2 bits → 4 colours (index 0 = backdrop).

Since the 4 sub-palettes are not fixed (unlike ZX), they are **fitted to the
image**: pixels are snapped to the master palette, 16×16 blocks are clustered with
k-means, then 4 sub-palettes are built and refined and quantization is performed.

NES options: backdrop mode (Auto/Black), palette region size (16×16 hardware /
8×8 free), image size in tiles.

NES export: PNG, `.pal` (32 bytes), CHR `.chr` (2bpp tiles with deduplication,
up to 256 tiles in the nametable), `.nam` (960 nametable + 64 attribute).

## Super Nintendo / SFC

Constraint model:

- master colour = RGB555 (15 bits, 32768 colours);
- the palette is chosen **per 8×8 tile** (rather than per 16×16 block like NES), up to 8 palettes;
- colour depth is set by an option: 2bpp (4 colours/palette), 4bpp (16 colours/palette, Mode 1),
  8bpp (256 colours — Mode 3, effectively photographic).

Palettes are fitted to the image: tiles are clustered with k-means, a palette is built
per group via median-cut, then tile assignment is refined and quantization is performed.

SNES export: PNG, `.pal` (CGRAM, 15-bit BGR words), CHR `.chr` (planar format for the
chosen depth, with deduplication), `.map` (tilemap, 16-bit entries: tile + palette + flags).

## Sega Master System and Mega Drive / Genesis

The same model as SNES 4bpp (palette per 8×8 tile, palette selection via median-cut +
k-means through the shared `paletteQuant.ts`); the only differences are the master
palette and the number of palettes:

- **Master System**: RGB222 master palette (64 colours), 2 palettes of 16 colours,
  palette selection per tile, 256×192 screen.
- **Mega Drive / Genesis**: RGB333 master palette (512 colours), 4 palettes of 16,
  selection per tile, 320×224 (NTSC) / 320×240 (PAL) screen.

Export: PNG, `.pal` (CRAM — SMS 1 byte/colour %00BBGGRR, MD 2 bytes/colour BE),
`.bin` (4bpp tiles — SMS planar format, MD packed 2 pixels per byte),
`.map` (name table, 16-bit entries with palette selection).
