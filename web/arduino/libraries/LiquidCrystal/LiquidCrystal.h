// repath's own code under its MIT licence, written from the HD44780 datasheet.
// The public names are kept for compatibility with sketches written for the
// Arduino LiquidCrystal library.

#ifndef REPATH_LIQUIDCRYSTAL_H
#define REPATH_LIQUIDCRYSTAL_H

#include <Arduino.h>
#include <Print.h>

#define LCD_5x8DOTS 0x00
#define LCD_5x10DOTS 0x04

class LiquidCrystal : public Print {
public:
	LiquidCrystal(uint8_t rs, uint8_t enable,
		uint8_t d0, uint8_t d1, uint8_t d2, uint8_t d3,
		uint8_t d4, uint8_t d5, uint8_t d6, uint8_t d7);
	LiquidCrystal(uint8_t rs, uint8_t rw, uint8_t enable,
		uint8_t d0, uint8_t d1, uint8_t d2, uint8_t d3,
		uint8_t d4, uint8_t d5, uint8_t d6, uint8_t d7);
	// Four data wires, on the module's D4 to D7.
	LiquidCrystal(uint8_t rs, uint8_t rw, uint8_t enable,
		uint8_t d4, uint8_t d5, uint8_t d6, uint8_t d7);
	LiquidCrystal(uint8_t rs, uint8_t enable,
		uint8_t d4, uint8_t d5, uint8_t d6, uint8_t d7);

	void begin(uint8_t cols, uint8_t rows, uint8_t charsize = LCD_5x8DOTS);

	void clear();
	void home();
	void setCursor(uint8_t col, uint8_t row);
	void setRowOffsets(int row0, int row1, int row2, int row3);
	void noDisplay();
	void display();
	void noBlink();
	void blink();
	void noCursor();
	void cursor();
	void scrollDisplayLeft();
	void scrollDisplayRight();
	void leftToRight();
	void rightToLeft();
	void autoscroll();
	void noAutoscroll();

	void createChar(uint8_t location, uint8_t charmap[]);
	void command(uint8_t value);
	virtual size_t write(uint8_t value);
	using Print::write;

private:
	void setPins(uint8_t rs, uint8_t rw, uint8_t enable, const uint8_t *data, uint8_t count);
	void latch(uint8_t value);
	void send(uint8_t value, bool characterData);

	uint8_t rsPin_;
	uint8_t rwPin_;
	uint8_t enablePin_;
	uint8_t dataPins_[8];
	uint8_t dataCount_;
	uint8_t rowCount_;
	uint8_t rowOffsets_[4];
	uint8_t displayFlags_;
	uint8_t entryFlags_;
};

#endif
