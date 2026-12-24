# The browser uses 100ms's core SDK, not its React package

`@100mslive/react-sdk` 0.13 only accepts React below 19, and Next 15's App Router needs React 19. `@100mslive/hms-video-store` is the same SDK without that limit. `src/video/hundredms.ts` wraps it.
