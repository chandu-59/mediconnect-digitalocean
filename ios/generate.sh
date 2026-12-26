#!/bin/bash
set -eu
cd "$(dirname "$0")"
export MEDICONNECT_URL="$(sed -n 's/^PUBLIC_API_URL=//p' ../deploy/targets/digitalocean.env | tr -d '\r')"
[[ "$MEDICONNECT_URL" == https://* ]] || { echo "Expected HTTPS deployment URL"; exit 1; }
swift MakeIcon.swift
xcodegen generate
