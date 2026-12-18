#!/bin/bash
# Source in a shell to use the IDE's matching toolchain without changing system defaults.
export DEVECO_HOME="${DEVECO_HOME:-/Applications/DevEco-Studio.app}"
export DEVECO_SDK_HOME="$DEVECO_HOME/Contents/sdk"
export JAVA_HOME="$DEVECO_HOME/Contents/jbr/Contents/Home"
export NODE_HOME="$DEVECO_HOME/Contents/tools/node"
export PATH="$NODE_HOME/bin:$JAVA_HOME/bin:$DEVECO_HOME/Contents/tools/ohpm/bin:$DEVECO_HOME/Contents/tools/hvigor/bin:$DEVECO_SDK_HOME/default/openharmony/toolchains:$PATH"
