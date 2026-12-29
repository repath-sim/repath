// repath's own MIT implementation of the HD44780's parallel bus.

#include "LiquidCrystal.h"

namespace {

// No R/W wire: the sketch never reads, and the pin is tied low on the board.
constexpr uint8_t NoPin = 255;

constexpr uint8_t ClearDisplay = 0x01;
constexpr uint8_t ReturnHome = 0x02;
constexpr uint8_t EntryMode = 0x04;
constexpr uint8_t IncrementAddress = 0x02;
constexpr uint8_t ShiftOnWrite = 0x01;
constexpr uint8_t DisplayControl = 0x08;
constexpr uint8_t ShowDisplay = 0x04;
constexpr uint8_t ShowCursor = 0x02;
constexpr uint8_t BlinkCursor = 0x01;
constexpr uint8_t ShiftDisplayLeft = 0x18;
constexpr uint8_t ShiftDisplayRight = 0x1C;
constexpr uint8_t FunctionSet = 0x20;
constexpr uint8_t EightBitBus = 0x10;
constexpr uint8_t TwoLineMode = 0x08;
constexpr uint8_t SetCgramAddress = 0x40;
constexpr uint8_t SetDdramAddress = 0x80;

} // namespace

LiquidCrystal::LiquidCrystal(uint8_t rs, uint8_t enable,
	uint8_t d0, uint8_t d1, uint8_t d2, uint8_t d3,
	uint8_t d4, uint8_t d5, uint8_t d6, uint8_t d7) {
	const uint8_t data[] = {d0, d1, d2, d3, d4, d5, d6, d7};
	setPins(rs, NoPin, enable, data, 8);
}

LiquidCrystal::LiquidCrystal(uint8_t rs, uint8_t rw, uint8_t enable,
	uint8_t d0, uint8_t d1, uint8_t d2, uint8_t d3,
	uint8_t d4, uint8_t d5, uint8_t d6, uint8_t d7) {
	const uint8_t data[] = {d0, d1, d2, d3, d4, d5, d6, d7};
	setPins(rs, rw, enable, data, 8);
}

LiquidCrystal::LiquidCrystal(uint8_t rs, uint8_t rw, uint8_t enable,
	uint8_t d4, uint8_t d5, uint8_t d6, uint8_t d7) {
	const uint8_t data[] = {d4, d5, d6, d7};
	setPins(rs, rw, enable, data, 4);
}

LiquidCrystal::LiquidCrystal(uint8_t rs, uint8_t enable,
	uint8_t d4, uint8_t d5, uint8_t d6, uint8_t d7) {
	const uint8_t data[] = {d4, d5, d6, d7};
	setPins(rs, NoPin, enable, data, 4);
}

void LiquidCrystal::setPins(uint8_t rs, uint8_t rw, uint8_t enable,
	const uint8_t *data, uint8_t count) {
	rsPin_ = rs;
	rwPin_ = rw;
	enablePin_ = enable;
	dataCount_ = count;
	for (uint8_t i = 0; i < count; ++i) dataPins_[i] = data[i];
	rowCount_ = 1;
	setRowOffsets(0x00, 0x40, 0x10, 0x50);
	displayFlags_ = ShowDisplay;
	entryFlags_ = IncrementAddress;
}

void LiquidCrystal::begin(uint8_t cols, uint8_t rows, uint8_t charsize) {
	rowCount_ = rows;
	setRowOffsets(0x00, 0x40, cols, 0x40 + cols);

	pinMode(rsPin_, OUTPUT);
	pinMode(enablePin_, OUTPUT);
	if (rwPin_ != NoPin) pinMode(rwPin_, OUTPUT);
	for (uint8_t i = 0; i < dataCount_; ++i) pinMode(dataPins_[i], OUTPUT);
	digitalWrite(rsPin_, LOW);
	digitalWrite(enablePin_, LOW);
	if (rwPin_ != NoPin) digitalWrite(rwPin_, LOW);

	// The controller takes up to 40 ms after power to come out of its reset.
	delay(50);

	// The datasheet's initialisation by instruction: three times "8-bit bus",
	// then, on four wires, "4-bit bus" while it still reads them as eight.
	const uint8_t wake = dataCount_ == 8 ? (FunctionSet | EightBitBus) : ((FunctionSet | EightBitBus) >> 4);
	latch(wake);
	delay(5);
	latch(wake);
	delayMicroseconds(150);
	latch(wake);
	delayMicroseconds(150);
	if (dataCount_ == 4) {
		latch(FunctionSet >> 4);
		delayMicroseconds(150);
	}

	uint8_t function = FunctionSet;
	if (dataCount_ == 8) function |= EightBitBus;
	if (rows > 1) {
		function |= TwoLineMode;
	} else if (charsize == LCD_5x10DOTS) {
		function |= LCD_5x10DOTS;
	}
	command(function);
	displayFlags_ = ShowDisplay;
	command(DisplayControl | displayFlags_);
	clear();
	entryFlags_ = IncrementAddress;
	command(EntryMode | entryFlags_);
}

void LiquidCrystal::setRowOffsets(int row0, int row1, int row2, int row3) {
	rowOffsets_[0] = row0;
	rowOffsets_[1] = row1;
	rowOffsets_[2] = row2;
	rowOffsets_[3] = row3;
}

void LiquidCrystal::clear() {
	command(ClearDisplay);
}

void LiquidCrystal::home() {
	command(ReturnHome);
}

void LiquidCrystal::setCursor(uint8_t col, uint8_t row) {
	const uint8_t rows = rowCount_ == 0 ? 1 : rowCount_;
	if (row >= rows) row = rows - 1;
	if (row >= sizeof(rowOffsets_)) row = sizeof(rowOffsets_) - 1;
	command(SetDdramAddress | (rowOffsets_[row] + col));
}

void LiquidCrystal::noDisplay() {
	displayFlags_ &= ~ShowDisplay;
	command(DisplayControl | displayFlags_);
}

void LiquidCrystal::display() {
	displayFlags_ |= ShowDisplay;
	command(DisplayControl | displayFlags_);
}

void LiquidCrystal::noBlink() {
	displayFlags_ &= ~BlinkCursor;
	command(DisplayControl | displayFlags_);
}

void LiquidCrystal::blink() {
	displayFlags_ |= BlinkCursor;
	command(DisplayControl | displayFlags_);
}

void LiquidCrystal::noCursor() {
	displayFlags_ &= ~ShowCursor;
	command(DisplayControl | displayFlags_);
}

void LiquidCrystal::cursor() {
	displayFlags_ |= ShowCursor;
	command(DisplayControl | displayFlags_);
}

void LiquidCrystal::scrollDisplayLeft() {
	command(ShiftDisplayLeft);
}

void LiquidCrystal::scrollDisplayRight() {
	command(ShiftDisplayRight);
}

void LiquidCrystal::leftToRight() {
	entryFlags_ |= IncrementAddress;
	command(EntryMode | entryFlags_);
}

void LiquidCrystal::rightToLeft() {
	entryFlags_ &= ~IncrementAddress;
	command(EntryMode | entryFlags_);
}

void LiquidCrystal::autoscroll() {
	entryFlags_ |= ShiftOnWrite;
	command(EntryMode | entryFlags_);
}

void LiquidCrystal::noAutoscroll() {
	entryFlags_ &= ~ShiftOnWrite;
	command(EntryMode | entryFlags_);
}

void LiquidCrystal::createChar(uint8_t location, uint8_t charmap[]) {
	// Rows go in top to bottom, so the address must count up even after rightToLeft().
	const uint8_t entry = entryFlags_;
	const bool decrement = !(entry & IncrementAddress);
	if (decrement) command(EntryMode | entry | IncrementAddress);
	command(SetCgramAddress | ((location & 0x07) << 3));
	for (uint8_t row = 0; row < 8; ++row) write(charmap[row]);
	if (decrement) command(EntryMode | entry);
}

void LiquidCrystal::command(uint8_t value) {
	send(value, false);
	// Clear Display and Return Home take 1.52 ms; the rest 37 µs.
	if (value == ClearDisplay || (value & 0xFE) == ReturnHome) {
		delay(2);
	} else {
		delayMicroseconds(50);
	}
}

size_t LiquidCrystal::write(uint8_t value) {
	send(value, true);
	delayMicroseconds(50);
	return 1;
}

// Put the low bits of `value` on the data pins and pulse E.
void LiquidCrystal::latch(uint8_t value) {
	for (uint8_t i = 0; i < dataCount_; ++i) digitalWrite(dataPins_[i], (value >> i) & 1);
	digitalWrite(enablePin_, HIGH);
	delayMicroseconds(1);
	digitalWrite(enablePin_, LOW);
}

void LiquidCrystal::send(uint8_t value, bool characterData) {
	digitalWrite(rsPin_, characterData ? HIGH : LOW);
	if (rwPin_ != NoPin) digitalWrite(rwPin_, LOW);
	if (dataCount_ == 4) latch(value >> 4);
	latch(value);
}
