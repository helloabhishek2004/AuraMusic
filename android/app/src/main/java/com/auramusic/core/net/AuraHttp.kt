package com.auramusic.core.net

import okhttp3.ConnectionPool
import okhttp3.Dns
import okhttp3.Interceptor
import okhttp3.OkHttpClient
import okhttp3.Response
import java.io.IOException
import java.net.Inet4Address
import java.net.InetAddress
import java.net.UnknownHostException
import java.util.concurrent.TimeUnit

/** One connection setup for everything that talks to YouTube. */
object AuraHttp {
    /**
     * Keeps the kind of address Android prefers first, then takes turns between IPv6 and IPv4.
     * YouTube lists eight of each and this version of OkHttp tries them in order, so without the
     * turns a network where one kind is dead would use up all its time before reaching the other.
     */
    val dns = object : Dns {
        override fun lookup(hostname: String): List<InetAddress> =
            takeTurns(Dns.SYSTEM.lookup(hostname))
    }

    private fun takeTurns(found: List<InetAddress>): List<InetAddress> {
        val preferIpv4 = found.firstOrNull() is Inet4Address
        val (first, second) = found.partition { (it is Inet4Address) == preferIpv4 }
        return (0 until maxOf(first.size, second.size))
            .flatMap { listOfNotNull(first.getOrNull(it), second.getOrNull(it)) }
    }

    val client: OkHttpClient by lazy {
        OkHttpClient.Builder()
            .dns(dns)
            .connectTimeout(5, TimeUnit.SECONDS)
            .readTimeout(15, TimeUnit.SECONDS)
            .writeTimeout(15, TimeUnit.SECONDS)
            .build()
    }

    /** Only the kind of address Android would not have picked. */
    private val otherWay: OkHttpClient by lazy {
        client.newBuilder()
            .connectionPool(ConnectionPool())
            .callTimeout(10, TimeUnit.SECONDS)
            .dns(object : Dns {
                override fun lookup(hostname: String): List<InetAddress> {
                    val found = Dns.SYSTEM.lookup(hostname)
                    val preferIpv4 = found.firstOrNull() is Inet4Address
                    return found.filter { (it is Inet4Address) != preferIpv4 }
                        .ifEmpty { throw UnknownHostException("$hostname has one kind of address") }
                }
            })
            .build()
    }

    @Volatile private var preferOtherWay = false

    private fun refused(response: Response) = response.code == 403 || response.code == 429

    /**
     * Google sometimes refuses one address of a Wi-Fi network while the other kind still works, so
     * a refusal is tried once the other way, and the way that worked is used from then on.
     */
    private fun proceedEitherWay(chain: Interceptor.Chain): Response {
        val request = chain.request()
        if (preferOtherWay) {
            try {
                val response = otherWay.newCall(request).execute()
                if (!refused(response)) return response
                response.close()
            } catch (_: IOException) {
                // This network may not have it
            }
            preferOtherWay = false
            return chain.proceed(request)
        }
        val response = chain.proceed(request)
        if (!refused(response)) return response
        val second = try {
            otherWay.newCall(request).execute()
        } catch (_: IOException) {
            return response
        }
        if (!second.isSuccessful) {
            second.close()
            return response
        }
        response.close()
        preferOtherWay = true
        return second
    }

    /** Fails on error pages, so a busy or blocked server is never read as an empty answer. */
    val api: OkHttpClient by lazy {
        client.newBuilder()
            .callTimeout(20, TimeUnit.SECONDS)
            .addInterceptor { chain ->
                val response = proceedEitherWay(chain)
                if (!response.isSuccessful) {
                    val code = response.code
                    response.close()
                    throw IOException("YouTube Music answered with HTTP $code")
                }
                response
            }
            .build()
    }
}
