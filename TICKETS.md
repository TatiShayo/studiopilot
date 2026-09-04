# TICKETS — StudioPilot Proofing Pipeline

## [TICKET-001] Single-Use HMAC Deliverable Approval Nonce
- **Blocked by**: None
- **Delivers**: Cryptographic approval generator preventing replay attacks and post-approval repudiation.
- **Verification**: `tests/portal-single-use-nonce.test.ts`

## [TICKET-002] Visual Canvas Coordinate Annotation Engine
- **Blocked by**: TICKET-001
- **Delivers**: Coordinate and timecode-anchored commenting system tied to asset revisions.
- **Verification**: Annotation positioning and persistence unit tests.

## [TICKET-003] Presigned High-Res Asset Downloader
- **Blocked by**: TICKET-002
- **Delivers**: S3/Supabase presigned URL generation with strict 15-minute expiration windows.
- **Verification**: URL expiration and signature verification tests.
