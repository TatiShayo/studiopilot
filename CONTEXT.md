# CONTEXT.md — Ubiquitous Domain Language (StudioPilot)

## Core Entities
- **DeliverableAsset**: A creative artifact (image, PDF, video) submitted to a client for review.
- **AssetVersion**: An immutable revision of a deliverable containing specific visual annotations and metadata.
- **ApprovalNonce**: A cryptographically signed single-use HMAC token recording irreversible client approval.
- **CanvasAnnotation**: Point or box comment attached to specific coordinates and timecodes of an asset version.

## Domain Invariants
- Once an approval nonce is redeemed, the corresponding `AssetVersion` status becomes locked and immutable.
- Annotations can never be deleted once a version is approved.
- Presigned download links must never exceed 15 minutes TTL.

## Forbidden Terminology
- Do not call creative assets "files"; use "Deliverable".
- Do not call revisions "drafts"; use "AssetVersion".
