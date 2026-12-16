import fs from 'node:fs/promises'
import path from 'node:path'
import { NextResponse } from 'next/server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const MIME_BY_EXT: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ filename: string }> }
) {
  const { filename } = await context.params
  const safeName = path.basename(filename || '')
  if (!safeName || !/^[a-zA-Z0-9._-]+$/.test(safeName)) {
    return NextResponse.json({ error: 'Invalid filename' }, { status: 400 })
  }

  const ext = (safeName.split('.').pop() || '').toLowerCase()
  const contentType = MIME_BY_EXT[ext]
  if (!contentType) {
    return NextResponse.json({ error: 'Unsupported file type' }, { status: 400 })
  }

  const uploadsDir = path.join(process.cwd(), 'public', 'uploads')
  const filePath = path.join(uploadsDir, safeName)
  try {
    const buf = await fs.readFile(filePath)
    return new NextResponse(buf, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Cache-Control': 'public, max-age=31536000, immutable',
        'X-Content-Type-Options': 'nosniff',
      },
    })
  } catch {
    if (ext !== 'webp') {
      const webpName = `${safeName.replace(/\.[^.]+$/, '')}.webp`
      try {
        const webpBuf = await fs.readFile(path.join(uploadsDir, webpName))
        return new NextResponse(webpBuf, {
          status: 200,
          headers: {
            'Content-Type': 'image/webp',
            'Cache-Control': 'public, max-age=31536000, immutable',
            'X-Content-Type-Options': 'nosniff',
          },
        })
      } catch {
        // lanjut 404
      }
    }
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }
}
