/**
 * The sketches the Uno examples carry in their Sketch box. Each does what the
 * example's hand-assembled program does (see the comment above each program in
 * examples.ts), so Compile on an example builds that example's own sketch.
 */

/** The blink with a counter on the serial port and a button on D2 copied to D12. */
export const BLINK_SKETCH = `// Blinks the LED on pin 13 every half second. Each time it comes on, sends the
// next digit of a count; each time it goes off, a newline. The button on pin 2
// lights the LED on pin 12 while it is held.

unsigned long next = 0;
bool on = false;
char digit = '0';

void setup() {
  Serial.begin(9600);
  pinMode(13, OUTPUT);
  pinMode(12, OUTPUT);
  pinMode(2, INPUT_PULLUP);
}

void loop() {
  digitalWrite(12, !digitalRead(2));   // pressed pulls pin 2 low
  if (millis() >= next) {
    next += 500;
    on = !on;
    digitalWrite(13, on);
    if (on) {
      digit = digit == '9' ? '0' : digit + 1;
      Serial.write(digit);
    } else {
      Serial.write('\\n');
    }
  }
}`;

/** An LED dimmed by a potentiometer, on the analog input that only a Nano has. */
export const DIMMER_SKETCH = `// Dimmer: the potentiometer on A7 sets the brightness of the LED on pin 9.
// An Uno has no A7.

void setup() {
}

void loop() {
  analogWrite(9, analogRead(A7) / 4);   // 0-1023 in, 0-255 out
  delay(10);
}`;

/** A knob on a Nano, sent by serial to a Mega: the Nano's half. */
export const REMOTE_SKETCH = `// Remote knob: the potentiometer on A7, sent on TX as one byte.

void setup() {
  Serial.begin(9600);
}

void loop() {
  Serial.write(analogRead(A7) / 4);   // 0-1023 in, 0-255 out
  delay(25);
}`;

/** And the Mega's, which has a serial port for the Nano and one for the monitor. */
export const RECEIVER_SKETCH = `// Remote dimmer: a byte from the Nano on Serial1 sets the brightness
// of the LED on pin 44. Serial stays free for the monitor.
// An Uno has no Serial1 and no pin 44.

void setup() {
  Serial.begin(9600);    // USB
  Serial1.begin(9600);   // pins 18 (TX) and 19 (RX)
}

void loop() {
  if (Serial1.available()) {
    int level = Serial1.read();
    analogWrite(44, level);
    Serial.println(level);
  }
}`;

/** A MAX7219 8×8 matrix on the SPI, with LedControl's set-up words written directly. */
export const MATRIX_SKETCH = `// A MAX7219 8x8 matrix on the SPI: DIN on 11, CLK on 13, CS on 10.
// Shows a smiley and a heart, half a second each.
#include <SPI.h>

const byte SMILEY[8] = {0x3C, 0x42, 0xA5, 0x81, 0xA5, 0x99, 0x42, 0x3C};
const byte HEART[8]  = {0x00, 0x66, 0xFF, 0xFF, 0xFF, 0x7E, 0x3C, 0x18};

void send(byte address, byte value) {
  digitalWrite(10, LOW);
  SPI.transfer(address);
  SPI.transfer(value);
  digitalWrite(10, HIGH);          // the rising edge latches the word
}

void show(const byte* picture) {
  for (byte row = 0; row < 8; row++) send(row + 1, picture[row]);
  delay(500);
}

void setup() {
  pinMode(10, OUTPUT);
  digitalWrite(10, HIGH);
  SPI.begin();
  SPI.beginTransaction(SPISettings(8000000, MSBFIRST, SPI_MODE0));
  send(0x0F, 0);   // test off
  send(0x0B, 7);   // scan all eight rows
  send(0x09, 0);   // no decode
  send(0x0A, 8);   // intensity
  send(0x0C, 1);   // on
}

void loop() {
  show(SMILEY);
  show(HEART);
}`;

/** The first line of Twinkle, Twinkle, Little Star on a buzzer at pin 11. */
export const MELODY_SKETCH = `// The first line of Twinkle, Twinkle, Little Star on the buzzer at pin 11.

const int C = 523, D = 587, E = 659, F = 698, G = 784, A = 880;

// A note of 'ms' milliseconds, then 50 ms of silence.
void note(int frequency, int ms) {
  tone(11, frequency, ms);
  delay(ms + 50);
}

void setup() {}

void loop() {
  note(C, 250); note(C, 250); note(G, 250); note(G, 250);
  note(A, 250); note(A, 250); note(G, 550);
  note(F, 250); note(F, 250); note(E, 250); note(E, 250);
  note(D, 250); note(D, 250); note(C, 550);
  delay(700);
}`;

/** The sketch of the 4051 example. */
export const MUX_SKETCH = `// Eight potentiometers on one analog pin, through a CD4051.
const int SELECT[] = {2, 3, 4};  // the 4051's A, B and C

void setup() {
  Serial.begin(9600);
  for (int bit = 0; bit < 3; bit++) pinMode(SELECT[bit], OUTPUT);
}

void loop() {
  for (int channel = 0; channel < 8; channel++) {
    for (int bit = 0; bit < 3; bit++) digitalWrite(SELECT[bit], bitRead(channel, bit));
    delayMicroseconds(10);
    Serial.print(analogRead(A0));
    Serial.print(channel < 7 ? " " : "\\r\\n");
  }
  delay(100);
}`;

/** The Arduino Servo library's Knob example. */
export const KNOB_SKETCH = `// Knob: the potentiometer on A0 turns the servo on pin 9 from 0 to 180 degrees.
#include <Servo.h>

Servo servo;

void setup() {
  servo.attach(9);
}

void loop() {
  int reading = analogRead(A0);                 // 0 to 1023
  servo.write(map(reading, 0, 1023, 0, 180));   // 0 to 180 degrees
  delay(15);
}`;

/** A 74HC595 driving a seven-segment digit, counting 0 to 9. */
export const COUNT_SKETCH = `// Counts 0 to 9 on a seven-segment digit through a 74HC595, one number every half second.
// D8 is its data, D12 its shift clock and D10 its latch.

// Segments a to g are bits 0 to 6.
const byte DIGITS[10] = {0x3F, 0x06, 0x5B, 0x4F, 0x66, 0x6D, 0x7D, 0x07, 0x7F, 0x6F};

void setup() {
  pinMode(8, OUTPUT);
  pinMode(10, OUTPUT);
  pinMode(12, OUTPUT);
}

void loop() {
  for (byte digit = 0; digit < 10; digit++) {
    digitalWrite(10, LOW);
    shiftOut(8, 12, MSBFIRST, DIGITS[digit]);
    digitalWrite(10, HIGH);        // the latch: all eight reach the outputs
    delay(500);
  }
}`;

/** The Arduino Button sketch, with the button to 5V and its own pull-down. */
export const BUTTON_SKETCH = `// Button: the LED on pin 13 is on while the button on pin 2 is held.
// The button joins pin 2 to 5V, and a resistor pulls it down when released.

void setup() {
  pinMode(13, OUTPUT);
  pinMode(2, INPUT);
}

void loop() {
  digitalWrite(13, digitalRead(2));
}`;

/** The Arduino AnalogReadSerial sketch, with a longer pause. */
export const POT_SKETCH = `// AnalogReadSerial: sends the potentiometer on A0, 0 to 1023, on serial
// about ten times a second.

void setup() {
  Serial.begin(9600);
}

void loop() {
  Serial.println(analogRead(A0));
  delay(100);
}`;

export const MOTOR_SKETCH = `// Fade, on a motor: pin 9 drives its transistor, and the speed goes up and down.
const int MOTOR = 9;
int duty = 0;     // 0 to 255
int change = 5;

void setup() {
  pinMode(MOTOR, OUTPUT);
}

void loop() {
  analogWrite(MOTOR, duty);
  duty += change;
  if (duty == 0 || duty == 255) change = -change;
  delay(30);
}`;

export const DISTANCE_SKETCH = `// Distance: an HC-SR04 with TRIG on pin 9 and ECHO on pin 10. Sound takes 58 us for each cm, there and back.
const int TRIG = 9;
const int ECHO = 10;

void setup() {
  Serial.begin(9600);
  pinMode(TRIG, OUTPUT);
  pinMode(ECHO, INPUT);
}

void loop() {
  digitalWrite(TRIG, HIGH);
  delayMicroseconds(10);
  digitalWrite(TRIG, LOW);
  unsigned long us = pulseIn(ECHO, HIGH, 30000);
  if (us == 0) {
    Serial.println("no echo");
  } else {
    Serial.println(us / 58);
  }
  delay(100);
}`;

export const RING_SKETCH = `// Ring: a light goes round 12 WS2812B LEDs on pin 6, with a tail behind it. Its colour changes slowly.
#include <Adafruit_NeoPixel.h>

const int COUNT = 12;
Adafruit_NeoPixel ring(COUNT, 6, NEO_GRB + NEO_KHZ800);

int head = 0;
byte hue = 0;

// Red, to green, to blue, and to red again.
uint32_t wheel(byte p) {
  if (p < 85) return ring.Color(255 - 3 * p, 3 * p, 0);
  p -= 85;
  if (p < 85) return ring.Color(0, 255 - 3 * p, 3 * p);
  p -= 85;
  return ring.Color(3 * p, 0, 255 - 3 * p);
}

void setup() {
  ring.begin();
}

void loop() {
  // Each LED to half of what it was. The library keeps the bytes in the order they are sent.
  byte *level = ring.getPixels();
  for (int i = 0; i < 3 * COUNT; i++) level[i] /= 2;
  ring.setPixelColor(head, wheel(hue));
  ring.show();
  head = (head + 1) % COUNT;
  hue += 5;
  delay(80);
}`;

export const CLIMATE_SKETCH = `// Climate: a DHT22 on pin 7 and a 16x2 LCD. It gives a new reading at most once in 2 seconds.
#include <DHT.h>
#include <LiquidCrystal_I2C.h>

DHT dht(7, DHT22);
LiquidCrystal_I2C lcd(0x27, 16, 2);

void setup() {
  dht.begin();
  lcd.init();
  lcd.backlight();
  lcd.print("DHT22 on pin 7");
}

void loop() {
  delay(2000);
  float humidity = dht.readHumidity();
  float celsius = dht.readTemperature();
  lcd.clear();
  if (isnan(humidity) || isnan(celsius)) {
    lcd.print("No answer");
    return;
  }
  lcd.print("Temp ");
  lcd.print(celsius, 1);
  lcd.write(0xDF);  // the LCD's degree sign
  lcd.print("C");
  lcd.setCursor(0, 1);
  lcd.print("Humidity ");
  lcd.print(humidity, 1);
  lcd.print("%");
}`;

export const THERMOMETER_SKETCH = `// Thermometer: a TMP36 on A0, 500 mV at 0 degrees C and 10 mV more for each degree.

void setup() {
  Serial.begin(9600);
}

void loop() {
  float volts = analogRead(A0) * 5.0 / 1024;
  float celsius = (volts - 0.5) * 100;
  Serial.println(celsius, 1);
  delay(100);
}`;

/** By the two libraries everybody reads a DS18B20 with. */
export const ONE_WIRE_SKETCH = `// Digital thermometer: a DS18B20 on pin 2, with 4.7 kohm from its data wire to 5 V.
#include <OneWire.h>
#include <DallasTemperature.h>

OneWire bus(2);
DallasTemperature sensors(&bus);

void setup() {
  Serial.begin(9600);
  sensors.begin();
  sensors.setWaitForConversion(false);  // or it asks the sensor all the time
}

void loop() {
  sensors.requestTemperatures();
  delay(750);  // a measurement at 12 bits
  Serial.println(sensors.getTempCByIndex(0), 4);
}`;

/** A keypad, a row at a time, with no library. */
export const KEYPAD_SKETCH = `// Keypad: rows on pins 9 to 6, columns on pins 5 to 2. Prints each key.

const char KEYS[4][5] = {"123A", "456B", "789C", "*0#D"};
const byte ROWS[] = {9, 8, 7, 6};
const byte COLUMNS[] = {5, 4, 3, 2};
char held = 0;

void setup() {
  Serial.begin(9600);
  for (byte pin : COLUMNS) pinMode(pin, INPUT_PULLUP);
}

// The key that is down, or 0. Only one row is low at a time: the others are inputs.
char readKeypad() {
  char key = 0;
  for (byte row = 0; row < 4; row++) {
    pinMode(ROWS[row], OUTPUT);
    for (byte column = 0; column < 4; column++) {
      if (digitalRead(COLUMNS[column]) == LOW) key = KEYS[row][column];
    }
    pinMode(ROWS[row], INPUT);
  }
  return key;
}

void loop() {
  char key = readKeypad();
  if (key != held && key) Serial.print(key);
  held = key;
  delay(10);   // longer than the contacts bounce
}`;

/** An LED that comes on when it gets dark, by a photoresistor. */
export const NIGHT_LIGHT_SKETCH = `// Night light: a photoresistor from 5 V to A0, and 10 k from A0 to ground.

const int DARK = 300;     // about 5 lux
const int LIGHT = 500;    // about 20 lux; between the two, the LED stays as it is

void setup() {
  pinMode(9, OUTPUT);
}

void loop() {
  int light = analogRead(A0);
  if (light < DARK) digitalWrite(9, HIGH);
  if (light > LIGHT) digitalWrite(9, LOW);
}`;

export const VOLTMETER_SKETCH = `// Voltmeter: A0 on a 128x64 OLED, with the last 128 measurements under it.
#include <Adafruit_SSD1306.h>

Adafruit_SSD1306 display(128, 64, &Wire);
byte bars[128];

void setup() {
  display.begin(SSD1306_SWITCHCAPVCC, 0x3C);
  display.setTextSize(3);
  display.setTextColor(SSD1306_WHITE);
}

void loop() {
  int reading = analogRead(A0);
  memmove(bars, bars + 1, 127);
  bars[127] = 1 + reading * 40L / 1024;

  display.clearDisplay();
  display.setCursor(0, 0);
  display.print(reading * 5.0 / 1024, 2);
  display.print(" V");
  for (int x = 0; x < 128; x++) {
    display.drawFastVLine(x, 64 - bars[x], bars[x], SSD1306_WHITE);
  }
  display.display();
  delay(20);
}`;

/** A number typed on a keypad, on a TM1637, by repath's two libraries for them. */
export const KEYPAD_DISPLAY_SKETCH = `// Keypad and display: type a number, and it comes in from the right. * clears.
// Keypad rows on pins 9 to 6, columns on 5 to 2; TM1637 CLK on 10, DIO on 11.
#include <Keypad.h>
#include <TM1637Display.h>

char keys[4][4] = {
  {'1', '2', '3', 'A'},
  {'4', '5', '6', 'B'},
  {'7', '8', '9', 'C'},
  {'*', '0', '#', 'D'}
};
byte rows[] = {9, 8, 7, 6};
byte columns[] = {5, 4, 3, 2};
Keypad keypad(makeKeymap(keys), rows, columns, 4, 4);
TM1637Display display(10, 11);
byte shown[4] = {0, 0, 0, 0};

void setup() {
  display.setBrightness(3);
  display.setSegments(shown);
}

void loop() {
  char key = keypad.getKey();
  if (key >= '0' && key <= '9') {
    memmove(shown, shown + 1, 3);
    shown[3] = display.encodeDigit(key - '0');
    display.setSegments(shown);
  }
  if (key == '*') {
    memset(shown, 0, 4);
    display.setSegments(shown);
  }
}`;

export const STEPPER_SKETCH = `// Stepper: the 28BYJ-48 turns a quarter turn one way, then back.
// IN1 to IN4 of its board on pins 8 to 11.
#include <Stepper.h>

const int TURN = 2048;              // steps in one turn of the shaft
Stepper motor(TURN, 8, 10, 9, 11);  // IN1, IN3, IN2, IN4: the order its windings want

void setup() {
  motor.setSpeed(10);               // turns a minute
}

void loop() {
  motor.step(TURN / 4);
  delay(500);
  motor.step(-TURN / 4);
  delay(500);
}`;
