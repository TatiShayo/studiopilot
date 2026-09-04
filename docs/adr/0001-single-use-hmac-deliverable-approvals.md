# ADR 0001: Single-Use HMAC Nonces and Immutability of Approved Deliverables

## Context
Creative agencies lose thousands of dollars when clients dispute approvals after costly production or media spend has occurred.

## Decision
1. **Single-Use HMAC Nonce**: Approvals generate a verifiable cryptographic token binding client metadata to the asset SHA-256 hash.
2. **Version Locking**: Approved assets cannot accept new revisions or deleted comments.
3. **Presigned Cloud Transfers**: Assets stream directly from cloud object storage via temporary signed URLs.

## Consequences
- **Positive**: Irrefutable client approval audit trail and zero server bandwidth bottlenecks.
- **Negative**: Requires strict token invalidation upon initial redemption to prevent replay attacks.
