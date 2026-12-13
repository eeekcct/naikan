# Tab history candidate

Keep the existing Expo Router detail routes and hardware/browser back behavior. Each Home/More/destination tab keeps a bounded, deduplicated recent-object trail (20 objects per tab, 8 tab IDs per exact Brain instance). Object links and bookshelf cards attach the origin tab; related objects opened from that detail inherit it. Use Tab history to reopen or clear it. No disk storage, private history is session-only, source changes discard previous histories.

This is an intermediate step toward independent navigator stacks. It does not preserve scroll offsets, arbitrary route state, file/category history or entire back stacks across tab changes. Full nested stack migration requires router/native back and deep-link acceptance separately.
