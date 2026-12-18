#include <napi/native_api.h>
#include "libkn_api.h"

static napi_value CreateScreen(napi_env env, napi_callback_info) {
    return reinterpret_cast<napi_value>(CafeController(env));
}

static napi_value Install(napi_env env, napi_callback_info info, bool sealer) {
    size_t count = 1;
    napi_value function;
    napi_valuetype type;
    if (napi_get_cb_info(env, info, &count, &function, nullptr, nullptr) != napi_ok || count != 1 ||
        napi_typeof(env, function, &type) != napi_ok || type != napi_function) {
        napi_throw_type_error(env, nullptr, "Invalid host callback");
        return nullptr;
    }
    if (sealer) CafeInstallSealer(env, function);
    else CafeInstallHost(env, function);
    return nullptr;
}

static napi_value InstallLoginSealer(napi_env env, napi_callback_info info) {
    return Install(env, info, true);
}

static napi_value InstallHost(napi_env env, napi_callback_info info) {
    return Install(env, info, false);
}

static napi_value HostEvent(napi_env env, napi_callback_info info) {
    constexpr size_t maxBytes = 2 * 1024 * 1024;
    size_t count = 2;
    napi_value values[2];
    int32_t event;
    void *data;
    size_t length;
    if (napi_get_cb_info(env, info, &count, values, nullptr, nullptr) != napi_ok || count != 2 ||
        napi_get_value_int32(env, values[0], &event) != napi_ok ||
        napi_get_arraybuffer_info(env, values[1], &data, &length) != napi_ok || length > maxBytes) {
        napi_throw_type_error(env, nullptr, "Invalid host event");
        return nullptr;
    }
    CafeHostEvent(event, data, static_cast<int32_t>(length));
    return nullptr;
}

static napi_value RegisterExports(napi_env env, napi_value exports) {
    androidx_compose_ui_arkui_init(env, exports);
    napi_property_descriptor methods[] = {
        {"createScreen", nullptr, CreateScreen, nullptr, nullptr, nullptr, napi_default, nullptr},
        {"installHost", nullptr, InstallHost, nullptr, nullptr, nullptr, napi_default, nullptr},
        {"hostEvent", nullptr, HostEvent, nullptr, nullptr, nullptr, napi_default, nullptr},
        {"installLoginSealer", nullptr, InstallLoginSealer, nullptr, nullptr, nullptr, napi_default, nullptr}
    };
    if (napi_define_properties(env, exports, sizeof(methods) / sizeof(methods[0]), methods) != napi_ok) return nullptr;
    return exports;
}

static napi_module cafe = {1, 0, nullptr, RegisterExports, "entry", nullptr, {nullptr}};
extern "C" __attribute__((constructor)) void RegisterCafe() { napi_module_register(&cafe); }
