# SPEC 001: Agency Asset Proofing & Single-Use Approval Engine

## Problem Statement
Agencies waste hours tracking client feedback across emails and suffer financial losses when clients claim they never approved a specific asset revision.

## Solution
A streamlined proofing portal featuring visual pinpoint annotations, version histories, and cryptographic single-use approval signatures.

## User Stories
1. As an agency producer, I want to upload new versions of an asset, so that the client can see what changed.
2. As a client, I want to click anywhere on a design to leave a comment, so that my feedback is unambiguous.
3. As an agency owner, I want cryptographic proof of client sign-off, so that our team is protected against revision disputes.

## Implementation Decisions
- Implement approval nonce verification in `src/lib/approvals.ts`.
- Annotation coordinate system in `src/lib/annotations.ts`.
- Presigned asset generator in `src/lib/storage.ts`.

## Testing Decisions
- Seam: `tests/portal-single-use-nonce.test.ts`.
- Verify single-use nonce consumption, replay attack prevention, and tamper detection.
