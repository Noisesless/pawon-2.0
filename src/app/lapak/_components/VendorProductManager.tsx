'use client'

import { useState, useEffect } from 'react'
import { getVendorProducts, createVendorProduct, updateVendorProduct, uploadVendorImage, deleteVendorProduct } from '@/app/actions/vendor-products'
import { getLapakCategories } from '@/app/actions/vendor-portal'
import { Package, Plus, Trash2, Edit, Image as ImageIcon, Loader2, X, CheckCircle2, DollarSign, Database, Tags } from 'lucide-react'
import Image from 'next/image'
import { urlFor } from '@/lib/img'
import { filterCategoriesForForm } from '@/lib/categories'
import ImageCropModal from '@/components/ImageCropModal'

export default function VendorProductManager({ vendorId }: { vendorId: string }) {
  const [products, setProducts] = useState<any[]>([])
  const [categories, setCategories] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [showForm, setShowForm] = useState(false)
  const [submitting, setSubmitting] = useState(false)

  // Form State
  const [editingProductId, setEditingProductId] = useState<string | null>(null)
  const [newName, setNewName] = useState('')
  const [newPrice, setNewPrice] = useState('')
  const [newStock, setNewStock] = useState('')
  const [newDesc, setNewDesc] = useState('')
  const [newCategoryId, setNewCategoryId] = useState('')
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [cropTargetFile, setCropTargetFile] = useState<File | null>(null)

  useEffect(() => {
    fetchProducts()
    fetchCategories()
  }, [])

  const readSessionToken = () => {
    try {
      const raw = localStorage.getItem('pawon_vendor_session')
      return raw ? JSON.parse(raw)?.token || undefined : undefined
    } catch {
      return undefined
    }
  }

  const fetchProducts = async () => {
    setLoading(true)
    const res = await getVendorProducts(vendorId, readSessionToken())
    if (res.success) setProducts(res.data)
    setLoading(false)
  }

  const fetchCategories = async () => {
    try {
      const res = await getLapakCategories()
      if (res.success && res.data) setCategories(res.data)
    } catch (err) {
      console.error('Failed to fetch categories:', err)
    }
  }

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (file) {
      setCropTargetFile(file)
    }
  }

  const handleCropConfirmed = (croppedFile: File) => {
    setSelectedFile(croppedFile)
    setPreviewUrl(URL.createObjectURL(croppedFile))
    setCropTargetFile(null)
  }

  const openAddForm = () => {
    setEditingProductId(null)
    setNewName('')
    setNewPrice('')
    setNewStock('')
    setNewDesc('')
    setNewCategoryId('')
    setSelectedFile(null)
    setPreviewUrl(null)
    setShowForm(true)
  }

  const openEditForm = (product: any) => {
    setEditingProductId(product._id)
    setNewName(product.name)
    setNewPrice(product.price.toString())
    setNewStock(product.stock.toString())
    setNewDesc(product.description || '')
    setNewCategoryId(product.categories?.[0] || '')
    setSelectedFile(null)
    setPreviewUrl(product.image ? urlFor(product.image).width(400).url() : null)
    setShowForm(true)
  }

  const handleSubmitProduct = async (e: React.FormEvent) => {
    e.preventDefault()
    
    // Validasi gambar hanya wajib saat tambah baru
    if (!editingProductId && !selectedFile) return alert('Pilih foto produk terlebih dahulu.')
    if (!newCategoryId) return alert('Silakan pilih kategori produk.')

    setSubmitting(true)
    
    let assetId: string | null = null

    // 1. Upload Image jika ada foto baru yang dipilih
    if (selectedFile) {
      const formData = new FormData()
      formData.append('file', selectedFile)
      const uploadRes = await uploadVendorImage(formData, vendorId, readSessionToken())

      if (!uploadRes.success || !uploadRes.assetId) {
        alert(uploadRes.error)
        setSubmitting(false)
        return
      }
      assetId = uploadRes.assetId
    }

    // 2. Simpan atau Perbarui Produk
    if (editingProductId) {
      // Mode Edit
      const productRes = await updateVendorProduct(
        editingProductId,
        vendorId,
        {
          name: newName,
          price: Number(newPrice),
          stock: Number(newStock),
          description: newDesc,
          assetId: assetId,
          categoryIds: [newCategoryId]
        },
        readSessionToken()
      )

      if (productRes.success) {
        setShowForm(false)
        fetchProducts()
      } else {
        alert(productRes.error)
      }
    } else {
      // Mode Tambah
      const productRes = await createVendorProduct(
        vendorId,
        {
          name: newName,
          price: Number(newPrice),
          stock: Number(newStock),
          description: newDesc,
          assetId: assetId!,
          categoryIds: [newCategoryId]
        },
        readSessionToken()
      )

      if (productRes.success) {
        setShowForm(false)
        fetchProducts()
      } else {
        alert(productRes.error)
      }
    }
    setSubmitting(false)
  }

  const handleDelete = async (id: string) => {
    if (!confirm('Hapus produk ini?')) return
    const res = await deleteVendorProduct(id, vendorId, undefined, readSessionToken())
    if (res.success) {
      fetchProducts()
      return
    }
    if ('requiresForce' in res && res.requiresForce) {
      const refCount = 'refCount' in res ? (res.refCount ?? 0) : 0
      const okForce = confirm(
        `Produk ini masih terhubung ke ${refCount} riwayat transaksi.\n\nHapus permanen dari katalog? (Nama produk tetap tersimpan aman di riwayat transaksi sebagai arsip.)`
      )
      if (!okForce) return
      const forceRes = await deleteVendorProduct(id, vendorId, { force: true }, readSessionToken())
      if (forceRes.success) fetchProducts()
      else alert(forceRes.error)
      return
    }
    alert(res.error)
  }

  return (
    <div className="space-y-6 pb-32">
      {/* List Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="p-2 bg-amber-100 rounded-xl">
            <Package className="w-5 h-5 text-amber-600" />
          </div>
          <h3 className="font-black text-slate-800 text-lg">Produk Saya</h3>
        </div>
        <button
          onClick={openAddForm}
          className="flex items-center gap-2 bg-green-600 text-white font-black px-4 py-2.5 rounded-2xl text-sm shadow-lg shadow-green-200 active:scale-95 transition-all"
        >
          <Plus className="w-4 h-4" />
          Tambah
        </button>
      </div>

      {/* Loading State */}
      {loading ? (
        <div className="flex flex-col items-center justify-center py-20 text-slate-400 gap-4">
          <Loader2 className="w-10 h-10 animate-spin" />
          <p className="font-bold text-sm uppercase tracking-widest">Memuat Produk...</p>
        </div>
      ) : products.length === 0 ? (
        <div className="bg-white border-2 border-dashed border-slate-200 rounded-[2.5rem] py-20 text-center px-6">
          <div className="bg-slate-50 w-20 h-20 rounded-full flex items-center justify-center mx-auto mb-6">
            <Package className="w-8 h-8 text-slate-300" />
          </div>
          <p className="text-slate-400 font-bold">Belum ada produk. Klik tombol tambah di atas.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4">
          {products.map((p) => (
            <div key={p._id} className="bg-white p-5 rounded-[2rem] shadow-sm border border-slate-100 flex items-center gap-5 group">
              <div className="relative w-20 h-20 rounded-2xl overflow-hidden flex-shrink-0 bg-slate-50">
                {p.image ? (
                  <Image src={urlFor(p.image).width(200).url()} alt={p.name} fill className="object-cover" />
                ) : (
                  <ImageIcon className="w-8 h-8 text-slate-200 absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2" />
                )}
              </div>
              <div className="flex-grow min-w-0">
                <h4 className="font-black text-slate-800 line-clamp-1">{p.name}</h4>
                <p className="text-green-700 font-bold text-sm mt-0.5">Rp{p.price.toLocaleString('id-ID')}</p>
                <div className="flex items-center gap-3 mt-1.5">
                  <span className="text-[10px] font-black uppercase tracking-widest text-slate-400 flex items-center gap-1">
                    <Database className="w-3 h-3" /> Stok: {p.stock}
                  </span>
                </div>
              </div>
              <div className="flex flex-col gap-2">
                <button 
                  onClick={() => openEditForm(p)}
                  className="p-3 text-slate-300 hover:text-blue-600 transition-colors active:scale-90 bg-slate-50 rounded-xl"
                >
                  <Edit className="w-5 h-5" />
                </button>
                <button 
                  onClick={() => handleDelete(p._id)}
                  className="p-3 text-slate-300 hover:text-red-600 transition-colors active:scale-90 bg-slate-50 rounded-xl"
                >
                  <Trash2 className="w-5 h-5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Add/Edit Product Modal */}
      {showForm && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-6 bg-slate-900/60 backdrop-blur-sm">
          <div className="bg-white w-full max-w-xl rounded-t-[3rem] sm:rounded-[3rem] p-8 max-h-[90vh] overflow-y-auto animate-in slide-in-from-bottom-20 duration-300 shadow-2xl">
            <div className="flex items-center justify-between mb-8">
              <h2 className="text-2xl font-black text-slate-900">{editingProductId ? 'Edit Produk' : 'Tambah Produk Baru'}</h2>
              <button onClick={() => setShowForm(false)} className="p-2 bg-slate-50 rounded-full text-slate-400 hover:bg-slate-100 transition-colors">
                <X className="w-6 h-6" />
              </button>
            </div>

            <form onSubmit={handleSubmitProduct} className="space-y-6">
              {/* Image Upload */}
              <div className="space-y-3">
                <label className="text-xs font-black text-slate-400 uppercase tracking-widest ml-1">Foto Produk</label>
                <div 
                  onClick={() => document.getElementById('file-input')?.click()}
                  className="relative aspect-video rounded-3xl border-2 border-dashed border-slate-200 bg-slate-50 flex flex-col items-center justify-center cursor-pointer overflow-hidden group hover:bg-slate-100 transition-all"
                >
                  {previewUrl ? (
                    <>
                      <Image src={previewUrl} alt="Preview" fill className="object-cover" />
                      <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                        <p className="text-white font-bold text-sm">Ubah Foto</p>
                      </div>
                    </>
                  ) : (
                    <>
                      <ImageIcon className="w-10 h-10 text-slate-300 mb-2 group-hover:scale-110 transition-transform" />
                      <p className="text-xs font-bold text-slate-400">Tekan untuk pilih foto</p>
                    </>
                  )}
                  <input id="file-input" type="file" accept="image/*" className="hidden" onChange={handleFileChange} />
                </div>
              </div>

              <div>
                <label className="text-xs font-black text-slate-400 uppercase tracking-widest ml-1 block mb-3">Informasi Barang</label>
                <div className="space-y-4">
                  <input
                    required
                    type="text"
                    placeholder="Nama Produk"
                    className="w-full p-5 bg-slate-50 border-none rounded-3xl focus:ring-2 focus:ring-green-600 outline-none transition-all font-bold text-slate-900"
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                  />
                  <div className="grid grid-cols-2 gap-4">
                    <div className="relative">
                      <DollarSign className="absolute left-5 top-5 w-5 h-5 text-slate-300" />
                      <input
                        required
                        type="number"
                        placeholder="Harga (Rp)"
                        className="w-full pl-14 pr-5 py-5 bg-slate-50 border-none rounded-3xl focus:ring-2 focus:ring-green-600 outline-none transition-all font-bold text-slate-900"
                        value={newPrice}
                        onChange={(e) => setNewPrice(e.target.value)}
                      />
                    </div>
                    <div className="relative">
                      <Database className="absolute left-5 top-5 w-5 h-5 text-slate-300" />
                      <input
                        required
                        type="number"
                        placeholder="Stok"
                        className="w-full pl-14 pr-5 py-5 bg-slate-50 border-none rounded-3xl focus:ring-2 focus:ring-green-600 outline-none transition-all font-bold text-slate-900"
                        value={newStock}
                        onChange={(e) => setNewStock(e.target.value)}
                      />
                    </div>
                  </div>
                  <textarea
                    rows={3}
                    placeholder="Deskripsi singkat (Bahan, rasa, atau ukuran)"
                    className="w-full p-5 bg-slate-50 border-none rounded-3xl focus:ring-2 focus:ring-green-600 outline-none transition-all font-bold text-slate-900 text-sm"
                    value={newDesc}
                    onChange={(e) => setNewDesc(e.target.value)}
                  />

                  {/* Category Selection */}
                  <div className="space-y-3">
                    <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 ml-1 flex items-center gap-1">
                      <Tags className="w-3 h-3" /> Pilih Kategori
                    </label>
                    <select
                      required
                      className="w-full p-5 bg-slate-50 border-none rounded-3xl focus:ring-2 focus:ring-green-600 outline-none transition-all font-bold text-slate-900 appearance-none cursor-pointer"
                      value={newCategoryId}
                      onChange={(e) => setNewCategoryId(e.target.value)}
                    >
                      <option value="">-- Pilih Kategori Produk --</option>
                      {filterCategoriesForForm(
                        categories,
                        'product',
                        newCategoryId ? [newCategoryId] : []
                      ).map((cat) => (
                        <option key={cat._id} value={cat._id}>
                          {cat.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              <button
                disabled={submitting}
                type="submit"
                className="w-full bg-slate-900 text-white font-black py-5 rounded-[2rem] shadow-xl active:scale-95 transition-all flex items-center justify-center gap-3"
              >
                {submitting ? (
                  <Loader2 className="w-6 h-6 animate-spin" />
                ) : (
                  <>
                    <CheckCircle2 className="w-6 h-6" />
                    <span>{editingProductId ? 'Simpan Perubahan' : 'Upload & Publikasi Produk'}</span>
                  </>
                )}
              </button>
            </form>
          </div>
        </div>
      )}

      <ImageCropModal
        file={cropTargetFile}
        onCancel={() => setCropTargetFile(null)}
        onConfirm={handleCropConfirmed}
      />
    </div>
  )
}
