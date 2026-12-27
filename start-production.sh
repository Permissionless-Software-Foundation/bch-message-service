#!/bin/bash

# Production start script for bch-message-service (PSF service pattern).
#
# No keys, wallets, mnemonics, or payment credentials are configured here:
# this service is stateless and never holds key material.

# HTTP port the Koa server listens on.
export PORT="${PORT:-5010}"

# Base URL of the BCH REST API (psf-bch-api v6).
export BCH_REST_URL="${BCH_REST_URL:-https://bch.fullstack.cash}"

# NOSTR_RELAY_WS is REQUIRED for the Nostr relay endpoints and has NO default.
# Set it in the deployment environment (or a deployment-local .env / compose
# environment), pointing at the deployment's Nostr relay WebSocket URL.
# If unset, the service starts with a warning and /nostr/* returns 503 JSON.
# export NOSTR_RELAY_WS="wss://<your-relay-host>"

# Optional tuning.
export NOSTR_TIMEOUT_MS="${NOSTR_TIMEOUT_MS:-15000}"
export CHAIN_TIMEOUT_MS="${CHAIN_TIMEOUT_MS:-20000}"
export RATE_LIMIT_WINDOW_MS="${RATE_LIMIT_WINDOW_MS:-60000}"
export RATE_LIMIT_MAX="${RATE_LIMIT_MAX:-30}"

export SVC_ENV="${SVC_ENV:-prod}"

npm start
