#include <Adafruit_NeoPixel.h>

#define RED  0xFF0000
#define BLUE 0x0040FF

Adafruit_NeoPixel ring(12, 6);
uint32_t colour = RED;
int head = 0;

void setup() {
  ring.begin();
}

void loop() {
  ring.clear();
  for (int i = 0; i < 5; i++)
    ring.setPixelColor((head + i) % 12, colour);
  ring.show();
  head = (head + 1) % 12;
  delay(60);
}
