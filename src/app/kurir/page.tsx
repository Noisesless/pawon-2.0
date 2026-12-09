'use client'

import { useState, useEffect } from 'react'
import Link from 'next/link'
import { getCourierByPhone, resumeCourierSession } from '@/app/actions/courier-portal'
import { Truck, Phone, ArrowRight, Loader2, Lock, ArrowLeft, BookOpen } from 'lucide-react'
import CourierDashboard from './_components/CourierDashboard'

const COURIER_SESSION_KEY = 'pawon_courier_session'

export default function CourierLoginPage() {
  const [phone, setPhone] = useState('')
  const [pin, setPin] = useState('')
  const [loading, setLoading] = useState(false)
  const [restoring, setRestoring] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [courierData, setCourierData] = useState<any>(null)

  useEffect(() => {
    try {
      const raw = localStorage.getItem(COURIER_SESSION_KEY)
      if (!raw) {
        setRestoring(false)
        return
      }
      const saved = JSON.parse(raw) as { id?: string; token?: string }
      if (!saved?.id || !saved?.token) {
        localStorage.removeItem(COURIER_SESSION_KEY)
        setRestoring(false)
        return
      }
      resumeCourierSession(saved.id, saved.token).then((res) => {
        if (res.success && res.data) {
          setCourierData(res.data)
        } else {
          localStorage.removeItem(COURIER_SESSION_KEY)
        }
        setRestoring(false)
      })
    } catch {
      localStorage.removeItem(COURIER_SESSION_KEY)
      setRestoring(false)
    }
  }, [])

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)
    setError(null)

    const res = await getCourierByPhone(phone, pin)
    if (res.success && res.data) {
      if (res.sessionToken) {
        localStorage.setItem(
          COURIER_SESSION_KEY,
          JSON.stringify({ id: res.data._id, token: res.sessionToken })
        )
      }
      setCourierData(res.data)
    } else {
      setError(res.error || 'Terjadi kesalahan.')
    }
    setLoading(false)
  }

  const handleLogout = () => {
    localStorage.removeItem(COURIER_SESSION_KEY)
    setCourierData(null)
    setPin('')
  }

  if (restoring) {
    return (
      <div className="min-h-[100dvh] bg-[var(--vibe-background)] flex items-center justify-center p-6">
        <Loader2 className="w-8 h-8 animate-spin text-[var(--vibe-accent-1)]" />
      </div>
    )
  }

  if (courierData) {
    return <CourierDashboard initialData={courierData} onLogout={handleLogout} />
  }

  return (
    <div className="relative min-h-[100dvh] bg-slate-900 flex items-center justify-center p-6 overflow-hidden">
      <div
        className="absolute inset-0 z-0 bg-cover bg-center bg-no-repeat"
        style={{ backgroundImage: "url('/hero.jpg')" }}
      >
        <div className="absolute inset-0 bg-slate-900/70 backdrop-blur-[2px]" />
      </div>
      <div className="relative z-10 bg-white w-full max-w-md p-6 sm:p-10 rounded-[2rem] sm:rounded-[3rem] shadow-2xl border border-white/20">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-xs font-black text-green-700 hover:underline mb-6"
        >
          <ArrowLeft className="w-4 h-4" /> Kembali ke Beranda
        </Link>
        <div className="text-center mb-8 sm:mb-10">
          <div className="inline-block p-4 bg-blue-50 rounded-3xl mb-4">
            <Truck className="w-10 h-10 text-blue-600" />
          </div>
          <h1 className="text-3xl font-black text-slate-900 tracking-tighter">Portal Kurir</h1>
          <p className="text-slate-400 font-bold mt-2 text-sm uppercase tracking-widest mb-4">Pondokrejo Logistik</p>
          <Link href="/manual/kurir" className="inline-flex items-center gap-1.5 text-xs font-black text-orange-600 bg-orange-50 px-4 py-2 rounded-xl hover:bg-orange-100 transition-colors">
            <BookOpen className="w-3.5 h-3.5" /> Baca Panduan Kurir
          </Link>
        </div>

        <form onSubmit={handleLogin} className="space-y-6">
          <div>
            <label className="block text-xs font-black text-slate-400 uppercase tracking-widest mb-3 ml-1">
              Nomor WhatsApp Kurir
            </label>
            <div className="relative">
              <Phone className="absolute left-5 top-5 w-5 h-5 text-slate-300" />
              <input
                required
                type="tel"
                placeholder="08123456789"
                className="w-full pl-14 pr-5 py-5 bg-slate-50 border-none rounded-3xl focus:ring-2 focus:ring-blue-600 outline-none transition-all font-bold text-slate-900"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-black text-slate-400 uppercase tracking-widest mb-3 ml-1">
              PIN Keamanan
            </label>
            <div className="relative">
              <Lock className="absolute left-5 top-5 w-5 h-5 text-slate-300" />
              <input
                required
                type="password"
                maxLength={6}
                placeholder="••••••"
                className="w-full pl-14 pr-5 py-5 bg-slate-50 border-none rounded-3xl focus:ring-2 focus:ring-blue-600 outline-none transition-all font-bold text-slate-900 tracking-[0.5em]"
                value={pin}
                onChange={(e) => setPin(e.target.value)}
              />
            </div>
          </div>

          {error && (
            <div className="bg-red-50 text-red-600 p-4 rounded-2xl text-xs font-bold text-center">
              {error}
            </div>
          )}

          <button
            disabled={loading}
            type="submit"
            className="w-full bg-slate-900 text-white font-black py-5 rounded-3xl shadow-xl active:scale-95 transition-all flex items-center justify-center gap-3 group"
          >
            {loading ? (
              <Loader2 className="w-6 h-6 animate-spin" />
            ) : (
              <>
                <span>Masuk Tugas</span>
                <ArrowRight className="w-5 h-5 group-hover:translate-x-1 transition-transform" />
              </>
            )}
          </button>
        </form>
      </div>
    </div>
  )
}
