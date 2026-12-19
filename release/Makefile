.PHONY: all dev build clean install uninstall help

SHELL := /bin/bash

# Default target
all: build

help:
	@echo "Silicon Twin Build System"
	@echo ""
	@echo "Commands:"
	@echo "  make dev        - Run development mode with hot reload"
	@echo "  make build      - Build all packages (AppImage, DEB, RPM)"
	@echo "  make clean      - Remove build artifacts"
	@echo "  make install    - Install from current build (requires AppImage)"
	@echo "  make uninstall  - Uninstall system-wide"

dev:
	npm run tauri dev

build:
	@echo "Building all packages..."
	./build-all.sh

clean:
	@echo "Cleaning build artifacts..."
	rm -rf dist/
	rm -rf build/
	rm -rf src-tauri/target/
	find src-tauri/target/release -name "*.so" -delete
	find src-tauri/target/release -name "*.dylib" -delete
	@echo "Clean complete"

install: build
	@echo "Installing Silicon Twin..."
	cd build/linux/ && sudo ./install.sh Silicon-Twin.AppImage

uninstall:
	@echo "Uninstalling Silicon Twin..."
	sudo ./packaging/uninstall.sh
