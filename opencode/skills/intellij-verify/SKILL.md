---
name: intellij-verify
description: Run on-demand IntelliJ IDEA headless inspections of specific Kotlin or Java files when the user explicitly requests IntelliJ verification.
---

# IntelliJ verification

Load and invoke this skill only when the user explicitly requests IntelliJ IDEA verification. Run from the checkout being reviewed; use `--project` for a project subdirectory and pass the exact project-relative `.kt`, `.kts`, or `.java` files to inspect. Never substitute the main checkout for a worktree.

```sh
python3 "<this skill's base directory>/verify.py" --project . -- src/main/kotlin/Example.kt
```

This opens the selected project in the installed macOS IntelliJ IDEA. Use it only on a trusted checkout: IDEA may write project metadata, import build configuration, and resolve dependencies using local tooling. The helper uses fresh IDE state and a temporary loopback MCP endpoint for each call. It does not configure OpenCode MCP or connect to a running IDE. The endpoint is accessible locally during verification; it is not an OS sandbox.

Report the IDEA status and findings alongside any normal project checks. Exit 0 means IDEA inspected every requested file; the JSON diagnostics may still contain errors. Exit 2 means verification was incomplete, and any returned findings still apply. An inspection with no diagnostics does not establish that compilation or tests pass.
