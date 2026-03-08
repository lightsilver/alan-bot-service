# Public Profile Mailbox Exposure Design

## Goal

Extend the public profile read surface so creator-twin external identity can expose `mailbox_address` alongside `handle` and `profile_url`.

## Scope

Phase 1 only changes the public profile projection and read surface.
It does not introduce new identity authority, auth, or A2A behavior.

## Design

- Keep `PublicProfile` as a small projection object.
- Expand `public_identity` to include:
  - `handle`
  - `profile_url`
  - `mailbox_address`
- Only populate `public_identity` when the canonical package carries `external_agent_identity`.
- Standard characters without external identity must not expose `public_identity`.
- API output remains read-only and envelope-based.

## Boundaries

- No runtime key changes
- No mailbox send/receive behavior
- No extra verification/provider fields in Phase 1
- No public profile write APIs in this slice
