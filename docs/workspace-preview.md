# Independent stack preview

Opt-in native/Web candidate via EXPO_PUBLIC_NAIKAN_TAB_STACKS=1. More > Independent tab preview uses Expo Router Tabs, with a separate Stack for Home and each of up to three configured destinations. It keeps the current root and detail routes unchanged. Source switching/settings remain in regular navigation; private sources are excluded from the candidate. Existing chapter resume remains intact. Native back, switching tabs mid-read, deep links, slot visibility and state retention require acceptance before replacing the regular shell. No persistence of navigation history.

Integrated as an opt-in candidate. Set Actions variable NAIKAN_TAB_STACKS=1 for a preview build; otherwise regular navigation stays active. No claim of native navigation acceptance.
