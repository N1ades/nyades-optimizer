/*
 * A small C API over libbpg's decoder for WebAssembly: one call decodes a BPG
 * file (its first frame), another gives each frame of it in turn as 8-bit
 * RGBA, as libbpg's own JS decoder (post.js) does, in one piece instead of a
 * line at a time. libbpg does the color conversion (YCbCr, YCgCo, RGB, BT.709
 * and BT.2020, limited range, 4:2:0/4:2:2 chroma), cuts deeper samples to 8
 * bits, divides premultiplied alpha out and folds a CMYK picture's W (black)
 * plane into its color, as BPG_OUTPUT_FORMAT_RGBA32 does.
 *
 * bpgw_decode(data, size, info) -> the decoder (bpgw_close frees it), or 0 if
 * the file isn't BPG or doesn't decode. info (12 int32 words):
 *   0  width                     6  premultiplied alpha
 *   1  height                    7  W plane (CMYK)
 *   2  chroma format (BPGImageFormatEnum: gray, 420, 422, 444, 420 video, 422 video)
 *   3  alpha                     8  limited range
 *   4  color space (BPGColorSpaceEnum: YCbCr, RGB, YCgCo, BT.709, BT.2020)
 *   5  bit depth                 9  animation
 *                               10  loop count (0: forever)
 * bpgw_frame(dec, rgba, delay) -> 0 with the next frame in rgba (width *
 * height * 4 bytes) and its duration, delay[0] / delay[1] seconds, or -1 when
 * there is none (after the only frame of a still image).
 */
#include <stdlib.h>
#include <emscripten.h>
#include "libbpg.h"

EMSCRIPTEN_KEEPALIVE
BPGDecoderContext *bpgw_decode(const uint8_t *data, int size, int *info)
{
    BPGDecoderContext *dec = bpg_decoder_open();
    BPGImageInfo p;
    if (!dec)
        return NULL;
    if (bpg_decoder_decode(dec, data, size) < 0 || bpg_decoder_get_info(dec, &p) < 0) {
        bpg_decoder_close(dec);
        return NULL;
    }
    info[0] = p.width;
    info[1] = p.height;
    info[2] = p.format;
    info[3] = p.has_alpha;
    info[4] = p.color_space;
    info[5] = p.bit_depth;
    info[6] = p.premultiplied_alpha;
    info[7] = p.has_w_plane;
    info[8] = p.limited_range;
    info[9] = p.has_animation;
    info[10] = p.loop_count;
    info[11] = 0;
    return dec;
}

EMSCRIPTEN_KEEPALIVE
int bpgw_frame(BPGDecoderContext *dec, uint8_t *rgba, int *delay)
{
    BPGImageInfo p;
    uint32_t y;
    if (bpg_decoder_get_info(dec, &p) < 0 || bpg_decoder_start(dec, BPG_OUTPUT_FORMAT_RGBA32) < 0)
        return -1;
    bpg_decoder_get_frame_duration(dec, &delay[0], &delay[1]);
    for (y = 0; y < p.height; y++)
        if (bpg_decoder_get_line(dec, rgba + (size_t)y * p.width * 4) < 0)
            return -1;
    return 0;
}

EMSCRIPTEN_KEEPALIVE
void bpgw_close(BPGDecoderContext *dec)
{
    bpg_decoder_close(dec);
}
