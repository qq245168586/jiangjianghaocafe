#include <napi/native_api.h>
#include "libkn_api.h"

static napi_value CreateScreen(napi_env env, napi_callback_info) {
    return reinterpret_cast<napi_value>(CafeController(env));
}

static napi_value RegisterExports(napi_env env, napi_value exports) {
    androidx_compose_ui_arkui_init(env, exports);
    napi_property_descriptor screen = {
        "createScreen", nullptr, CreateScreen, nullptr, nullptr, nullptr, napi_default, nullptr
    };
    if (napi_define_properties(env, exports, 1, &screen) != napi_ok) return nullptr;
    return exports;
}

static napi_module cafe = {1, 0, nullptr, RegisterExports, "entry", nullptr, {nullptr}};
extern "C" __attribute__((constructor)) void RegisterCafe() { napi_module_register(&cafe); }
