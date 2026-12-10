package org.naikan.readingfixture

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class ReadingFixtureModule : Module() {
  private val record by lazy {
    ReadingRecord(checkNotNull(appContext.reactContext).noBackupFilesDir)
  }

  override fun definition() = ModuleDefinition {
    Name("NaikanReadingFixture")
    Function("read") { record.read() }
    Function("write") { value: String -> record.write(value) }
  }
}