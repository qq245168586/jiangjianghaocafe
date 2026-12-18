#include <napi/native_api.h>
#include "libkn_api.h"

static napi_value CreateScreen(napi_env env, napi_callback_info) {
    return reinterpret_cast<napi_value>(CafeController(env));
}

static napi_value InstallLoginSealer(napi_env env, napi_callback_info info) {
    size_t count = 1;
    napi_value function;
    napi_valuetype type;
    if (napi_get_cb_info(env, info, &count, &function, nullptr, nullptr) != napi_ok || count != 1 ||
        napi_typeof(env, function, &type) != napi_ok || type != napi_function) {
        napi_throw_type_error(env, nullptr, "Invalid login sealer");
        return nullptr;
    }
    CafeInstallSealer(env, function);
    return nullptr;
}

static napi_value RegisterExports(napi_env env, napi_value exports) {
    androidx_compose_ui_arkui_init(env, exports);
    napi_property_descriptor methods[] = {
        {"createScreen", nullptr, CreateScreen, nullptr, nullptr, nullptr, napi_default, nullptr},
        {"installLoginSealer", nullptr, InstallLoginSealer, nullptr, nullptr, nullptr, napi_default, nullptr}
    };
    if (napi_define_properties(env, exports, sizeof(methods) / sizeof(methods[0]), methods) != napi_ok) return nullptr;
    return exports;
}

static napi_module cafe = {1, 0, nullptr, RegisterExports, "entry", nullptr, {nullptr}};
extern "C" __attribute__((constructor)) void RegisterCafe() { napi_module_register(&cafe); }
