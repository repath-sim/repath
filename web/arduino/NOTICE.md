# Libraries added by repath

| Library | Version | Licence | From |
| --- | --- | --- | --- |
| Adafruit BusIO | 1.17.4, unmodified; the I²C and SPI device classes only | MIT, in `LICENSE` beside it | https://github.com/adafruit/Adafruit_BusIO, commit 3b8364267c3ee6e16bad91bc2101aefbd5b5915f |
| Adafruit GFX Library | 2.0.1, unmodified; the core and its built-in font, laid flat out of `src/`; without the other fonts and the TFT and grey OLED classes | BSD-2-Clause, in `license.txt` beside it | https://github.com/adafruit/Adafruit-GFX-Library, commit 2f0b8dfb1ac8f1d8efefe6eca3d9b04dd8df4cf3 |
| Adafruit NeoPixel | 1.16.0, unmodified; the files an Uno needs | LGPL-3.0-or-later, in `COPYING` beside it | https://github.com/adafruit/Adafruit_NeoPixel, commit 3a8bb927cfe1106f7c66856b18a5fbd7fedffa45 |
| Adafruit SSD1306 | 2.5.18, unmodified; without its examples | BSD-3-Clause, in `license.txt` beside it | https://github.com/adafruit/Adafruit_SSD1306, commit 67dee7c809a9b1442362f1ba331cf4105e222526 |
| Adafruit Unified Sensor | 1.2.0, unmodified; without its examples | Apache-2.0, in `LICENSE.txt` beside it | https://github.com/adafruit/Adafruit_Sensor, commit 4c9ff123f3e11636b0dce56b35ed7096da159b30 |
| DHT sensor library | 1.4.7, unmodified; without its examples | MIT, in `license.txt` beside it | https://github.com/adafruit/DHT-sensor-library, commit f7d625462e6033f373e51f8c67f88fc429535b47 |
| DallasTemperature | 3.9.0, unmodified; without its examples. From 4.0 it says MIT, but its sources do not | LGPL-2.1-or-later, in `COPYING` beside it | https://github.com/milesburton/Arduino-Temperature-Control-Library, commit 964939db38a85a9653ea15b286be875f7233aac8 |
| IRremote | 4.7.1, unmodified; `src/` without the template for a new protocol | MIT, in `LICENSE` beside it | https://github.com/Arduino-IRremote/Arduino-IRremote, commit 498dc591b255d8ba2e239c875804bdab2ab0fe91 |
| Keypad | repath's own | MIT | https://github.com/repath-sim/repath |
| LiquidCrystal | repath's own | MIT | https://github.com/repath-sim/repath |
| LiquidCrystal_I2C | repath's own | MIT | https://github.com/repath-sim/repath |
| OneWire | 2.3.8, unmodified; without its examples | MIT, in the header of `OneWire.cpp`, with the notice of Dallas Semiconductor for its CRC | https://github.com/PaulStoffregen/OneWire, commit 72249e22ef9092b0750e303d266199965a89e500 |
| Stepper | repath's own | MIT | https://github.com/repath-sim/repath |
| TM1637Display | repath's own | MIT | https://github.com/repath-sim/repath |

# Files for the ATtiny85 added by repath

`install-attiny85.tar` holds files taken unchanged from the avr-gcc that Arduino
publishes for Linux, `avr-gcc-7.3.0-atmel3.6.1-arduino7-x86_64-pc-linux-gnu.tar.bz2`
from https://downloads.arduino.cc/tools/ (`web/scripts/attiny.mjs` names each file and
the archive's SHA-256). They are built from the same GCC and avr-libc as the release's
compiler, whose sources the release's source tar holds; Arduino's build scripts are at
https://github.com/arduino/toolchain-avr.

| Files | Licence |
| --- | --- |
| `libgcc.a`, `libgcov.a`, the device specs | GPL-3.0-or-later with the GCC Runtime Library Exception, so that a program built with them is not under the GPL |
| `crtattiny85.o`, `libattiny85.a`, `libc.a`, `libm.a`, `libprintf_*.a`, `libscanf_*.a`, the linker scripts and the headers, from avr-libc 2.0.0 and binutils | BSD-3-Clause (avr-libc), as in its headers; GPL-3.0-or-later (the linker scripts, from binutils) |

# Board files added by repath

| File | Version | Licence | From |
| --- | --- | --- | --- |
| `variants/tinyx5/pins_arduino.h`, in `arduino-attiny85.tar`: the pins of an ATtiny85 | repath's own | MIT | https://github.com/repath-sim/repath |
| `cores/arduino/Tone.cpp`, in `arduino-attiny85.tar`: `tone()` on Timer1, in place of the core's for this chip | repath's own | MIT | https://github.com/repath-sim/repath |
| `variants/eightanaloginputs/pins_arduino.h`, the pins of a Nano | Arduino AVR Boards 1.8.8, unmodified | LGPL-2.1-or-later, as the Arduino core in the release | https://github.com/arduino/ArduinoCore-avr/tree/1.8.8/variants/eightanaloginputs |
