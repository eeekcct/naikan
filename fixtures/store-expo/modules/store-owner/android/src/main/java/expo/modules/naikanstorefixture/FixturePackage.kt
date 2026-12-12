package expo.modules.naikanstorefixture

import android.content.Context

internal fun fixturePackage(context: Context?): Boolean = context?.packageName == "dev.naikan.storeownerfixture"
