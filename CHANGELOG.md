# Changelog

## 0.8.0 — 2026-12-25

The default Codex MCP registration is now `deepseek-peer`. DSH tools use the `codex_peer_` prefix. Update DSH scripts and any Codex policies tied to the previous server name. The package identity is unchanged.

## 0.7.2 — 2026-12-21

Tool descriptions on both sides now guide agents to reuse an explicit model choice and ask only when needed. The host handles the selection dialog, with chat as a fallback.

## 0.7.1 — 2026-12-18

Checks DSH model capabilities and configuration before creating sessions. Reports recorded, inherited and unknown selections. Rejects concurrent changes and accepts an optional expectedModelRevision from a previous session listing.

## 0.7.0 — 2026-12-18

Adds model discovery and session-scoped model and reasoning selection from Codex to DSH. Both directions now expose 14 tools. DSH model IDs shared by multiple providers require a provider ID.

## 0.6.1 — 2026-12-17

Renamed the plugin to PeerBridge with localized DSH display names. The package name, plugin ID and MCP registration are unchanged.

Persists the effective default model on new Codex sessions even if local indexing fails. Effort-only changes no longer overwrite model choices. Rechecks the queue and model after resume.

## 0.6.0 — 2026-12-17

Adds Codex model discovery and per-session model and reasoning settings to DSH. Persists empty sessions with a generated name when none is supplied. Keeps the reverse MCP tool set unchanged.

## 0.5.4 — 2026-12-17

Supports DSH 0.3 starting with 0.3.0-rc.1. Uses the Web entry URL event on new hosts and retains the 0.2 login API. The exact MCP route authenticates local Codex requests with its own Bearer token independently of browser login.

## 0.5.3 — 2026-11-27

Distinguishes Codex backend session creation and bridge-only empty-session discovery from native-list and live UI visibility. Preserves created IDs when the visibility check fails and provides a local desktop link when available. After queue acceptance, requests the matching desktop's background wake route so a cold thread can consume its queued message. Failed or unavailable wake retains the original acceptance receipt and warns against resending; a launch request is never reported as confirmed delivery.

## 0.5.2 — 2026-11-18

First standalone DSH Codex Bridge project, extracted from the standard-plugin branch of Codex DeepSeek Bridge. Keeps the `peerbridge-dsh-plugin` package identity for upgrades.

Fixes registration recovery, ownership-aware offline cleanup, lifecycle rollback, concurrent HTTP session disposal, plugin name collisions, pending-question validation and cancellation, and partial creation receipts. Adds cross-review regression tests and isolated real-host coexistence/uninstall validation. See [review notes](docs/review.md) and [cleanup guide](docs/uninstall.md).

## Earlier versions

0.5.0 introduced the standard single-install DSH bundle. 0.5.1 used native per-call Codex and DSH host context for source attribution. Earlier development history remains in [the original repository](https://github.com/qiuYliangM/codex-deepseek-bridge/tree/feat/dsh-single-install).
