## Context

The controller currently acquires the provider/socket/project reservation before launching preparation or builds. Compose startup needs serialization for fresh workload observation and exact ownership attribution, but private launch builds do not touch the Compose project.

## Goals / Non-Goals

- Allow independent launch builds to overlap and service ready-to-start operations in queue order.
- Preserve the instance transition, admission and exact ownership checks, and keep the shared project name.
- External Docker/Compose mutations remain outside controller arbitration.

## Decisions

- Keep the existing instance reservation for the entire launch. A normal Compose launch joins the project queue after builds and before fresh dependency and workload checks. Direct execution uses the same queue. Hold the reservation through readiness and failure cleanup.
- An owned Compose replacement joins that FIFO queue before stopping its workload and keeps the reservation through build and startup settlement. The replacement therefore cannot lose its vacated service slot to another controller start, including one whose implicit dependencies overlap. Independent preparation and builds may continue. Ordinary stops retain their existing exact ownership behavior.
- Use the issued operation's cancellation signal for startup queue entries; remove cancelled entries before dispatch. Scope shutdown also cancels a pre-issue replacement wait and drains it before cleanup. Replay remains bound to the existing journal issuance.

## Risks / Trade-offs

- Queue order follows arrival at the reservation boundary: before stopping an owned Compose replacement or just before starting other workloads. A replacement build, slow readiness check, or cleanup delays queued starts in that project.
