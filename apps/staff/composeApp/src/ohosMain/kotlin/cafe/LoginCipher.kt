@file:OptIn(kotlinx.cinterop.ExperimentalForeignApi::class, kotlin.experimental.ExperimentalNativeApi::class)

package cafe

import kotlinx.cinterop.*
import platform.ArkTS.ArkTS_Napi_NativeModule.*
import platform.posix.memcpy

// Only the main ArkTS event loop owns the handler. The host supplies CryptoArchitectureKit.
private var seal: ((ByteArray, ByteArray, ByteArray) -> LoginCiphertext)? = null

@CName("CafeInstallSealer")
fun installSealer(env: napi_env, function: napi_value) = memScoped {
    if (seal != null) return@memScoped
    val result = alloc<napi_refVar>()
    check(napi_create_reference(env, function, 1u, result.ptr) == napi_ok)
    val ref = checkNotNull(result.value)
    seal = { spki, aad, plaintext -> callSealer(env, ref, spki, aad, plaintext) }
}

private fun callSealer(env: napi_env, ref: napi_ref, vararg data: ByteArray) = memScoped {
    val scope = alloc<napi_handle_scopeVar>()
    check(napi_open_handle_scope(env, scope.ptr) == napi_ok)
    try {
        val receiver = alloc<napi_valueVar>()
        val function = alloc<napi_valueVar>()
        val output = alloc<napi_valueVar>()
        check(napi_get_undefined(env, receiver.ptr) == napi_ok)
        check(napi_get_reference_value(env, ref, function.ptr) == napi_ok)
        val inputs = allocArray<napi_valueVar>(data.size)
        data.forEachIndexed { index, bytes ->
            val pointer = alloc<COpaquePointerVar>()
            val length = bytes.size.toULong()
            check(napi_create_arraybuffer(env, length, pointer.ptr, inputs + index) == napi_ok)
            bytes.usePinned { memcpy(pointer.value, it.addressOf(0), length) }
        }
        check(napi_call_function(env, receiver.value, function.value, data.size.toULong(), inputs, output.ptr) == napi_ok)
        fun part(index: UInt): ByteArray {
            val value = alloc<napi_valueVar>()
            val buffer = alloc<COpaquePointerVar>()
            val length = alloc<ULongVar>()
            check(napi_get_element(env, output.value, index, value.ptr) == napi_ok)
            check(napi_get_arraybuffer_info(env, value.value, buffer.ptr, length.ptr) == napi_ok)
            return checkNotNull(buffer.value).readBytes(length.value.toInt())
        }
        LoginCiphertext(part(0u), part(1u), part(2u))
    } finally {
        napi_close_handle_scope(env, scope.value)
    }
}

internal actual fun encryptLogin(spki: ByteArray, aad: ByteArray, plaintext: ByteArray): LoginCiphertext =
    checkNotNull(seal).invoke(spki, aad, plaintext)
