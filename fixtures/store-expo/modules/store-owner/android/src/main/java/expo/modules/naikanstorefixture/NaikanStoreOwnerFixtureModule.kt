package expo.modules.naikanstorefixture

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class NaikanStoreOwnerFixtureModule : Module() {
  private val owner = StoreOwner()

  override fun definition() = ModuleDefinition {
    Name("NaikanStoreOwnerFixture")
    Function("command") { op: Double, account: Double, repo: Double, generation: Double, ticket: Double ->
      if (!fixturePackage(appContext.reactContext)) denied()
      else owner.command(op, account, repo, generation, ticket)
    }
    OnActivityEntersBackground { owner.lock() }
    OnDestroy { owner.destroy() }
  }
}
