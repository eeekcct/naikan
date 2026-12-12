#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
tools=${KOTLIN_TOOLS:?directory with compiler and runtime jars}
java=${JAVA_HOME:?JDK17 directory}/bin/java
output=${OWNER_JAR:?absolute path for local output jar}
owner=modules/store-owner/android/src/main/java/expo/modules/naikanstorefixture/StoreOwner.kt
"$java" -cp "$tools/*" org.jetbrains.kotlin.cli.jvm.K2JVMCompiler \
  -no-reflect -no-stdlib -classpath "$tools/kotlin-stdlib-2.2.0.jar" -jvm-target 17 -Werror \
  -d "$output" "$owner" host/OwnerProbe.kt
"$java" -cp "$output:$tools/kotlin-stdlib-2.2.0.jar" expo.modules.naikanstorefixture.OwnerProbeKt
