import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from 'react'
import type { NoteRow } from '../types/database'
import { createSupabaseClient } from '../lib/supabase'

const NOTE_IMAGES_BUCKET = 'note-images'
const MAX_SOURCE_IMAGE_SIZE = 10 * 1024 * 1024
const MAX_COMPRESSED_IMAGE_SIZE = 4 * 1024 * 1024
const ACCEPTED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp'])

type NoteCard = NoteRow & { imageUrl: string | null }

export default function NotesScreen({
  supabase,
  userId,
}: {
  supabase: ReturnType<typeof createSupabaseClient>
  userId: string
}) {
  const [notes, setNotes] = useState<NoteCard[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [editingNote, setEditingNote] = useState<NoteCard | null>(null)
  const [formOpen, setFormOpen] = useState(false)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [color, setColor] = useState('#1F2937')
  const [opacity, setOpacity] = useState(100)
  const [imageFile, setImageFile] = useState<File | null>(null)
  const [imageRemoved, setImageRemoved] = useState(false)
  const [imagePreviewUrl, setImagePreviewUrl] = useState<string | null>(null)

  const loadNotes = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const { data, error: notesError } = await supabase
        .from('notes')
        .select('*')
        .order('updated_at', { ascending: false })
      if (notesError) throw new Error(notesError.message)

      const loadedNotes = await Promise.all((data ?? []).map(async (note) => {
        if (!note.image_path) return { ...note, imageUrl: null }
        const { data: imageData, error: imageError } = await supabase.storage
          .from(NOTE_IMAGES_BUCKET)
          .createSignedUrl(note.image_path, 3600)
        if (imageError) throw new Error(`No se pudo abrir la imagen de “${note.name}”: ${imageError.message}`)
        return { ...note, imageUrl: imageData.signedUrl }
      }))
      setNotes(loadedNotes)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudieron cargar tus notas.')
    } finally {
      setLoading(false)
    }
  }, [supabase])

  useEffect(() => {
    void loadNotes()
  }, [loadNotes])

  useEffect(() => {
    if (!imageFile) {
      setImagePreviewUrl(null)
      return
    }
    const url = URL.createObjectURL(imageFile)
    setImagePreviewUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [imageFile])

  function resetForm() {
    setEditingNote(null)
    setName('')
    setDescription('')
    setColor('#1F2937')
    setOpacity(100)
    setImageFile(null)
    setImageRemoved(false)
    setFormOpen(false)
  }

  function openNewNote() {
    setError('')
    setEditingNote(null)
    setName('')
    setDescription('')
    setColor('#1F2937')
    setOpacity(100)
    setImageFile(null)
    setImageRemoved(false)
    setFormOpen(true)
  }

  function openEditNote(note: NoteCard) {
    setError('')
    setEditingNote(note)
    setName(note.name)
    setDescription(note.description)
    setColor(note.color)
    setOpacity(note.background_opacity)
    setImageFile(null)
    setImageRemoved(false)
    setFormOpen(true)
  }

  function chooseImage(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0]
    event.currentTarget.value = ''
    if (!file) return
    if (!ACCEPTED_IMAGE_TYPES.has(file.type)) {
      setError('Selecciona una imagen JPG, PNG o WebP.')
      return
    }
    if (file.size > MAX_SOURCE_IMAGE_SIZE) {
      setError('La imagen original no puede superar 10 MB.')
      return
    }
    setError('')
    setImageFile(file)
    setImageRemoved(false)
  }

  async function saveNote(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving) return
    setError('')
    setSaving(true)
    let uploadedPath: string | null = null
    let saved = false
    try {
      if (imageFile) {
        const compressedImage = await compressImage(imageFile)
        const newPath = `${userId}/${crypto.randomUUID()}.jpg`
        const { error: uploadError } = await supabase.storage
          .from(NOTE_IMAGES_BUCKET)
          .upload(newPath, compressedImage, {
            contentType: 'image/jpeg',
            upsert: false,
          })
        if (uploadError) throw new Error(uploadError.message)
        uploadedPath = newPath
      }

      const imagePath = uploadedPath ?? (
        imageRemoved ? null : editingNote?.image_path ?? null
      )
      const values = {
        name: name.trim(),
        description: description.trim(),
        color,
        background_opacity: opacity,
        image_path: imagePath,
        updated_at: new Date().toISOString(),
      }
      const result = editingNote
        ? await supabase.from('notes').update(values).eq('id', editingNote.id).eq('owner_id', userId)
        : await supabase.from('notes').insert({ ...values, owner_id: userId })
      if (result.error) throw new Error(result.error.message)
      saved = true

      const previousPath = editingNote?.image_path
      let cleanupWarning = ''
      if (previousPath && previousPath !== imagePath) {
        const { error: removeError } = await supabase.storage
          .from(NOTE_IMAGES_BUCKET)
          .remove([previousPath])
        if (removeError) {
          cleanupWarning = `La nota se guardó, pero no se pudo borrar su imagen anterior: ${removeError.message}`
        }
      }
      resetForm()
      await loadNotes()
      if (cleanupWarning) setError(cleanupWarning)
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'No se pudo guardar la nota.'
      if (uploadedPath && !saved) {
        const { error: cleanupError } = await supabase.storage
          .from(NOTE_IMAGES_BUCKET)
          .remove([uploadedPath])
        setError(cleanupError
          ? `${message} No se pudo limpiar la imagen nueva: ${cleanupError.message}`
          : message)
      } else {
        setError(message)
      }
    } finally {
      setSaving(false)
    }
  }

  async function deleteNote(note: NoteCard) {
    if (!window.confirm(`¿Borrar la nota “${note.name}”?`)) return
    setError('')
    setDeletingId(note.id)
    try {
      let cleanupWarning = ''
      const { error: deleteError } = await supabase
        .from('notes')
        .delete()
        .eq('id', note.id)
        .eq('owner_id', userId)
      if (deleteError) throw new Error(deleteError.message)

      if (note.image_path) {
        const { error: removeError } = await supabase.storage
          .from(NOTE_IMAGES_BUCKET)
          .remove([note.image_path])
        if (removeError) {
          cleanupWarning = `La nota se borró, pero no se pudo borrar su imagen: ${removeError.message}`
        }
      }
      await loadNotes()
      if (cleanupWarning) setError(cleanupWarning)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo borrar la nota.')
    } finally {
      setDeletingId(null)
    }
  }

  const previewImage = imagePreviewUrl ?? (
    imageRemoved ? null : editingNote?.imageUrl ?? null
  )

  return (
    <div className="page-content notes-page">
      <section className="notes-toolbar">
        <div>
          <span className="eyebrow">ESPACIO PERSONAL</span>
          <p>Ideas, recordatorios y referencias.</p>
        </div>
        <button className="primary-button" onClick={openNewNote} type="button">
          Nueva nota
        </button>
      </section>

      {error && !formOpen && (
        <div className="alert" role="alert">
          <span>{error}</span>
          {!formOpen && <button className="retry-button" onClick={() => void loadNotes()} type="button">Reintentar</button>}
        </div>
      )}
      {loading && <div className="loading-line">Cargando notas…</div>}
      {!loading && notes.length > 0 && (
        <div className="notes-grid">
          {notes.map((note) => (
            <article
              className="note-card"
              key={note.id}
              style={{ backgroundColor: hexToRgba(note.color, note.background_opacity / 100) }}
            >
              {note.imageUrl && <img alt="" className="note-card-image" src={note.imageUrl} />}
              <div className="note-card-content">
                <h2>{note.name}</h2>
                {note.description && <p>{note.description}</p>}
              </div>
              <div className="note-card-actions">
                <button className="secondary-button" onClick={() => openEditNote(note)} type="button">
                  Editar
                </button>
                <button
                  className="text-button danger-text"
                  disabled={deletingId === note.id}
                  onClick={() => void deleteNote(note)}
                  type="button"
                >
                  {deletingId === note.id ? 'Borrando…' : 'Borrar'}
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
      {!loading && !notes.length && (
        <div className="notes-empty">
          <strong>Aún no tienes notas</strong>
          <span>Crea una nota para guardar algo importante.</span>
        </div>
      )}

      {formOpen && (
        <div
          className="note-dialog-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !saving) resetForm()
          }}
        >
          <section aria-labelledby="note-dialog-title" aria-modal="true" className="settings-dialog note-dialog" role="dialog">
            <header className="settings-header">
              <div>
                <span className="eyebrow">NOTAS</span>
                <h2 id="note-dialog-title">{editingNote ? 'Editar nota' : 'Nueva nota'}</h2>
              </div>
              <button aria-label="Cerrar" className="icon-button" disabled={saving} onClick={resetForm} type="button">×</button>
            </header>
            <form className="settings-content" onSubmit={(formEvent) => void saveNote(formEvent)}>
              <label className="settings-field">
                Nombre
                <input autoFocus maxLength={80} onChange={(formEvent) => setName(formEvent.target.value)} required value={name} />
              </label>
              <label className="settings-field">
                Descripción corta <span className="optional">opcional</span>
                <textarea maxLength={280} onChange={(formEvent) => setDescription(formEvent.target.value)} rows={3} value={description} />
              </label>
              <label className="settings-field">
                Color de fondo
                <input aria-label="Color de fondo de la nota" onChange={(formEvent) => setColor(formEvent.target.value)} type="color" value={color} />
              </label>
              <label className="settings-field">
                Transparencia del fondo: {opacity}%
                <input
                  max="100"
                  min="0"
                  onChange={(formEvent) => setOpacity(Number(formEvent.target.value))}
                  step="5"
                  type="range"
                  value={opacity}
                />
              </label>
              <label className="settings-field note-image-picker">
                Imagen opcional
                <input accept="image/jpeg,image/png,image/webp" onChange={chooseImage} type="file" />
                <small>Se comprime antes de guardarse en almacenamiento privado.</small>
              </label>
              {previewImage && (
                <div className="note-image-preview">
                  <img alt="Vista previa de la nota" src={previewImage} />
                  <button
                    className="text-button danger-text"
                    onClick={() => {
                      setImageFile(null)
                      setImageRemoved(true)
                    }}
                    type="button"
                  >
                    Quitar imagen
                  </button>
                </div>
              )}
              {error && <p className="settings-error" role="alert">{error}</p>}
              <div className="settings-actions">
                <button className="secondary-button" disabled={saving} onClick={resetForm} type="button">Cancelar</button>
                <button className="primary-button" disabled={saving || !name.trim()} type="submit">
                  {saving ? 'Guardando…' : 'Guardar nota'}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
    </div>
  )
}

function hexToRgba(hex: string, opacity: number) {
  const red = Number.parseInt(hex.slice(1, 3), 16)
  const green = Number.parseInt(hex.slice(3, 5), 16)
  const blue = Number.parseInt(hex.slice(5, 7), 16)
  return `rgba(${red}, ${green}, ${blue}, ${opacity})`
}

async function compressImage(file: File) {
  const image = await createImageBitmap(file)
  try {
    let scale = Math.min(1, 1280 / Math.max(image.width, image.height))
    for (let resizeAttempt = 0; resizeAttempt < 4; resizeAttempt += 1) {
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(image.width * scale))
      canvas.height = Math.max(1, Math.round(image.height * scale))
      const context = canvas.getContext('2d')
      if (!context) throw new Error('No se pudo preparar la imagen.')
      context.drawImage(image, 0, 0, canvas.width, canvas.height)
      for (const quality of [0.82, 0.68, 0.54]) {
        const compressed = await new Promise<Blob>((resolve, reject) => {
          canvas.toBlob(
            (blob) => blob ? resolve(blob) : reject(new Error('No se pudo comprimir la imagen.')),
            'image/jpeg',
            quality,
          )
        })
        if (compressed.size <= MAX_COMPRESSED_IMAGE_SIZE) return compressed
      }
      scale *= 0.75
    }
  } finally {
    image.close()
  }
  throw new Error('La imagen no se pudo comprimir al tamaño permitido.')
}
