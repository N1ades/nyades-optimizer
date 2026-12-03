/* Single-threaded HEVC encoder bridge. Input consists of planar 8-bit 4:2:0 frames. */
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include "kvazaar.h"

static const kvz_api *api;
static kvz_encoder *encoder;
static unsigned char *output;
static int width, height, pts;

void end_encoder(void) {
  if (encoder) api->encoder_close(encoder);
  encoder = NULL;
  free(output);
  output = NULL;
}

int begin_encoder(int w, int h, int qp, int preset, int intra, int rate) {
  static const char *presets[] = {"ultrafast", "superfast", "veryfast", "faster", "fast", "medium", "slow"};
  end_encoder();
  api = kvz_api_get(8);
  kvz_config *cfg = api->config_alloc();
  if (!cfg || !api->config_init(cfg)) return 0;
  if (preset < 0 || preset > 6) preset = 2;
  api->config_parse(cfg, "preset", presets[preset]);
  api->config_parse(cfg, "gop", "0");
  cfg->width = width = w;
  cfg->height = height = h;
  cfg->framerate_num = rate;
  cfg->framerate_denom = 1000;
  cfg->qp = qp;
  cfg->lossless = (qp == 0);
  cfg->intra_period = intra;
  cfg->threads = 0;
  cfg->owf = 0;
  cfg->wpp = 0;
  cfg->vps_period = 1;
  cfg->enable_logging_output = 0;
  encoder = api->encoder_open(cfg);
  api->config_destroy(cfg);
  pts = 0;
  return encoder != NULL;
}

unsigned char *output_data(void) { return output; }

int encode_frame(const unsigned char *yuv) {
  kvz_picture *pic = NULL;
  if (yuv) {
    pic = api->picture_alloc(width, height);
    if (!pic) return -1;
    pic->pts = pts++;
    for (int p = 0; p < 3; p++) {
      int w = p ? width / 2 : width;
      int h = p ? height / 2 : height;
      int stride = p ? pic->stride / 2 : pic->stride;
      for (int y = 0; y < h; y++) {
        memcpy(pic->data[p] + y * stride, yuv, w);
        yuv += w;
      }
    }
  }
  kvz_data_chunk *chunks = NULL;
  uint32_t len = 0;
  int ok = api->encoder_encode(encoder, pic, &chunks, &len, NULL, NULL, NULL);
  if (pic) api->picture_free(pic);
  if (!ok) return -1;
  if (len) {
    unsigned char *allocation = realloc(output, len);
    if (!allocation) { api->chunk_free(chunks); return -1; }
    output = allocation;
    unsigned char *dest = output;
    for (kvz_data_chunk *part = chunks; part; part = part->next) {
      memcpy(dest, part->data, part->len);
      dest += part->len;
    }
  }
  if (chunks) api->chunk_free(chunks);
  return len;
}
