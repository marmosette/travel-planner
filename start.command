#!/bin/sh
cd "$(dirname "$0")" || exit
exec node start.mjs --open
