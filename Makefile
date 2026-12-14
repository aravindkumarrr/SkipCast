PYTHON ?= python
.PHONY: start dev
start:
	$(PYTHON) run.py
dev:
	$(PYTHON) run.py --dev
