// UiTextMirror.h - remembers the text currently written on the UI LCD (gfx2)
// so /api/screen can report it: tests read the printer screen without a human
// looking at it (plan item API-screen, V 2026-09-12: text mirror only).
//
// How: gfx2 is this subclass of Arduino_ST7735. Every printed character goes
// through the virtual write(); runs of characters printed one after another
// form a segment (start x/y, text, colour). Every filled rectangle goes through
// the virtual writeFillRectPreclipped(); a fill that covers a segment's centre
// erases it - this is how fillScreen() and the "erase the old number, print the
// new one" pattern clear the mirror. A new segment starting at the exact same
// x/y replaces the old one.
//
// What it does NOT see: pictures, icons, button colours - only text (the plan
// says so: a drawing defect like the 09-11 coloured buttons stays invisible).
// Fill rects drawn by the font itself (text background) are ignored while a
// character is being written. Cost: UI_MIRROR_SEGS * 40 B of RAM, no flash
// pictures, drawing unchanged.
#pragma once
#include <Arduino_GFX_Library.h>

#define UI_MIRROR_SEGS 32   // badges draw each letter twice (x, x+1) for bold
#define UI_MIRROR_TEXT 28

struct UiTextSeg {
  int16_t x, y;          // where print() started (baseline for GFX fonts)
  int16_t x1;            // cursor x after the last character
  int16_t top, bot;      // approximate text box, for the erase test
  uint16_t color;        // RGB565 text colour
  uint8_t len;
  char txt[UI_MIRROR_TEXT];
};

class MirroredST7735 : public Arduino_ST7735 {
public:
  using Arduino_ST7735::Arduino_ST7735;

  UiTextSeg seg[UI_MIRROR_SEGS];
  uint8_t nseg = 0;

  size_t write(uint8_t c) override {
    int16_t sx = cursor_x, sy = cursor_y;
    inWrite = true;
    size_t n = Arduino_ST7735::write(c);
    inWrite = false;
    if (c < 32 || c > 126) { cur = -1; return n; }   // \r, \n, non-ASCII: break the run
    if (cur < 0 || sx != endX || sy != endY) startSeg(sx, sy);
    UiTextSeg &s = seg[cur];
    if (s.len < UI_MIRROR_TEXT - 1) { s.txt[s.len++] = (char)c; s.txt[s.len] = 0; }
    s.x1 = cursor_x;
    endX = cursor_x; endY = cursor_y;
    return n;
  }

  void writeFillRectPreclipped(int16_t x, int16_t y, int16_t w, int16_t h, uint16_t color) override {
    if (!inWrite) erase(x, y, w, h);
    Arduino_ST7735::writeFillRectPreclipped(x, y, w, h, color);
  }

private:
  int8_t cur = -1;
  int16_t endX = 0, endY = 0;
  bool inWrite = false;

  void removeAt(uint8_t i) {
    for (uint8_t j = i; j + 1 < nseg; j++) seg[j] = seg[j + 1];
    nseg--;
  }

  void erase(int16_t x, int16_t y, int16_t w, int16_t h) {
    for (int i = nseg - 1; i >= 0; i--) {
      int16_t cx = (seg[i].x + seg[i].x1) / 2, cy = (seg[i].top + seg[i].bot) / 2;
      if (cx >= x && cx < x + w && cy >= y && cy < y + h) removeAt(i);
    }
    cur = -1;
  }

  void startSeg(int16_t sx, int16_t sy) {
    for (int i = nseg - 1; i >= 0; i--)
      if (seg[i].x == sx && seg[i].y == sy) removeAt(i);   // reprinted in place
    if (nseg >= UI_MIRROR_SEGS) removeAt(0);              // full: drop the oldest
    UiTextSeg &s = seg[nseg];
    s.x = sx; s.y = sy; s.x1 = sx;
    if (gfxFont) { s.top = sy - 14 * textsize_y; s.bot = sy + 5 * textsize_y; }  // baseline
    else         { s.top = sy;                   s.bot = sy + 8 * textsize_y; }  // top-left
    s.color = textcolor;
    s.len = 0; s.txt[0] = 0;
    cur = nseg++;
  }
};
