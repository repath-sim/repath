/*
 * The pins of a bare ATtiny85 as a sketch numbers them: 0 to 4 are PB0 to PB4, and 5
 * is PB5, the RESET leg. A1 to A3 are the converter's inputs on PB2, PB4 and PB3, and
 * analogRead(1) reads what analogRead(A1) does. analogWrite gives PWM on PB0 and PB1,
 * which Timer0 drives.
 *
 * Written for repath, for the arduino:avr core. MIT licence, as repath.
 */

#ifndef Pins_Arduino_h
#define Pins_Arduino_h

#include <avr/pgmspace.h>

#define NUM_DIGITAL_PINS            6
#define NUM_ANALOG_INPUTS           4
#define analogInputToDigitalPin(p)  ((p) == 0 ? 5 : (p) == 1 ? 2 : (p) == 2 ? 4 : (p) == 3 ? 3 : -1)
#define digitalPinHasPWM(p)         ((p) == 0 || (p) == 1)

/* The LED of a Digispark. */
#define LED_BUILTIN 1

/* The I2C pins of the USI. */
#define PIN_WIRE_SDA (0)
#define PIN_WIRE_SCL (2)

static const uint8_t SDA = PIN_WIRE_SDA;
static const uint8_t SCL = PIN_WIRE_SCL;

/* The analog names are apart from the pin numbers: they are the converter's channel. */
#define ANALOG_NAME 0x80
#define PIN_A0 (ANALOG_NAME | 0)
#define PIN_A1 (ANALOG_NAME | 1)
#define PIN_A2 (ANALOG_NAME | 2)
#define PIN_A3 (ANALOG_NAME | 3)

static const uint8_t A0 = PIN_A0;
static const uint8_t A1 = PIN_A1;
static const uint8_t A2 = PIN_A2;
static const uint8_t A3 = PIN_A3;

#define analogPinToChannel(p) ((p) & 0x07)

/* So that pinMode(A1) and digitalWrite(A1) find the leg too. */
#define tinyPin(p) (((p) & ANALOG_NAME) ? (uint8_t)analogInputToDigitalPin((p) & 0x07) : (uint8_t)(p))
#undef digitalPinToPort
#undef digitalPinToBitMask
#undef digitalPinToTimer
#define digitalPinToPort(P)    (pgm_read_byte(digital_pin_to_port_PGM + tinyPin(P)))
#define digitalPinToBitMask(P) (pgm_read_byte(digital_pin_to_bit_mask_PGM + tinyPin(P)))
#define digitalPinToTimer(P)   (pgm_read_byte(digital_pin_to_timer_PGM + tinyPin(P)))

#define digitalPinToInterrupt(p)  ((p) == 2 ? 0 : NOT_AN_INTERRUPT)

#define digitalPinToPCICR(p)    (((p) >= 0 && (p) <= 5) ? (&GIMSK) : ((uint8_t *)0))
#define digitalPinToPCICRbit(p) 5
#define digitalPinToPCMSK(p)    (((p) >= 0 && (p) <= 5) ? (&PCMSK) : ((uint8_t *)0))
#define digitalPinToPCMSKbit(p) (p)

#ifdef ARDUINO_MAIN

const uint16_t PROGMEM port_to_mode_PGM[] = {
	NOT_A_PORT,
	NOT_A_PORT,
	(uint16_t) &DDRB,
};

const uint16_t PROGMEM port_to_output_PGM[] = {
	NOT_A_PORT,
	NOT_A_PORT,
	(uint16_t) &PORTB,
};

const uint16_t PROGMEM port_to_input_PGM[] = {
	NOT_A_PORT,
	NOT_A_PORT,
	(uint16_t) &PINB,
};

const uint8_t PROGMEM digital_pin_to_port_PGM[] = { PB, PB, PB, PB, PB, PB };

const uint8_t PROGMEM digital_pin_to_bit_mask_PGM[] = { _BV(0), _BV(1), _BV(2), _BV(3), _BV(4), _BV(5) };

const uint8_t PROGMEM digital_pin_to_timer_PGM[] = { TIMER0A, TIMER0B, NOT_ON_TIMER, NOT_ON_TIMER, NOT_ON_TIMER, NOT_ON_TIMER };

#endif

#endif
