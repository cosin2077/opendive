# Security Policy

## Scope

OpenDive processes screen frames, privacy masks, and agent tool calls. We treat the following as high-priority security issues:

- Failure of physical pixel masking (`masks`) that could leak masked regions before encoding or transmission
- Unintended transmission of frames, audio, or credentials without explicit host invocation
- Unauthorized tool execution, duplicate-call bypass, or cross-origin / scope escapes in host or Studio tool drivers
- Secret leakage (API keys, ephemeral `auth_token`s) in errors, logs, or network payloads

## Reporting a Vulnerability

**Please do not report security vulnerabilities through public GitHub Issues.**

Instead, please report them privately via GitHub's **Private Vulnerability Reporting** ("Security" → "Advisories" → "Report a vulnerability") on this repository.

When submitting a report, please include:

- A minimal reproduction using **synthetic screenshots, fictional accounts, and dummy keys** (never attach real API keys, private screen captures, browser profiles, or raw auth headers)
- Affected `@opendive/stream` version and runtime environment (Node.js / browser)
- Potential impact and any suggested mitigation

We aim to acknowledge private reports within 72 hours and coordinate disclosure once a fix is verified and released.
