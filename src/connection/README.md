# Native GitHub connection

- The native app route and injected runtime are described in `../application/README.md`. The default release does not supply ports or attach a controller.
- Create one stable `createNativeConnectionController(session)` (from `./native`) with the application's initialized `GitHubSession`. Render `DeviceFlowScreen` as a standalone route or `DeviceFlowPanel` inside existing settings (from `./screen`). Unmount the panel on blur, or pass `visible={false}` on a retained route so that leaving it cancels the challenge.
- Import the screen and native factory only from the native route/build. Keep them out of the synthetic web demo. There is no built-in Client ID, credential store, or real transport in this module.
- The app owns the shared session's startup, foreground/recheck, logout, and access presentation. The controller owns only the current connection attempt and its AppState subscription; it does not keep the shared session foregrounded or update navigation. Observe the controller via `subscribe`/`getSnapshot` if the app needs a notification that the first connect finished. The session remains the source of truth for ongoing access.
- Device polling can be cancelled until authorization is handed to `GitHubSession.connect`. After handoff the session owns the durable transaction and only the UI notification is suppressed on unmount. Local cancellation does not revoke GitHub-side authorization.
- The system browser launch uses Expo SDK 58 `Linking.openURL` on the fixed HTTPS verification URL, with no callback or credentials. React Native `AppState` gates polling; resuming uses the core transport clock, which must measure elapsed time including device sleep.

API references: [Expo SDK 58 Linking](https://docs.expo.dev/versions/v58.0.0/sdk/linking/), [React Native AppState](https://reactnative.dev/docs/appstate).
