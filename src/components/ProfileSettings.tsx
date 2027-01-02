import { useEffect, useRef, useState, type ChangeEvent, type PointerEvent } from 'react'
import { themes, isThemeId, type ThemeId } from '../themes'

const MAX_SOURCE_IMAGE_SIZE = 10 * 1024 * 1024
const SOURCE_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp'])

export type ProfileSettingsProps = {
  email: string
  displayName: string
  avatarUrl: string | null
  theme: ThemeId
  themeSaving: boolean
  animationsEnabled: boolean
  timeZone: string
  settingsReady: boolean
  settingsError: string
  onClose: () => void
  onThemeChange: (theme: ThemeId) => void
  onSaveProfile: (displayName: string | null, animationsEnabled: boolean) => Promise<string | null>
  onSaveTimeZone: (timeZone: string) => Promise<string | null>
  onChangePassword: (password: string) => Promise<string | null>
  onExportData: () => Promise<string | null>
  onSaveAvatar: (image: Blob) => Promise<string | null>
  onSignOut: () => void
}

export default function ProfileSettings({
  email,
  displayName,
  avatarUrl,
  theme,
  themeSaving,
  animationsEnabled,
  timeZone,
  settingsReady,
  settingsError,
  onClose,
  onThemeChange,
  onSaveProfile,
  onSaveTimeZone,
  onChangePassword,
  onExportData,
  onSaveAvatar,
  onSignOut,
}: ProfileSettingsProps) {
  const [name, setName] = useState(displayName)
  const [animations, setAnimations] = useState(animationsEnabled)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [cropFile, setCropFile] = useState<File | null>(null)
  const [nextTimeZone, setNextTimeZone] = useState(timeZone)
  const [password, setPassword] = useState('')
  const [passwordConfirm, setPasswordConfirm] = useState('')

  useEffect(() => {
    setName(displayName)
    setAnimations(animationsEnabled)
  }, [displayName, animationsEnabled])

  function choosePhoto(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0]
    event.currentTarget.value = ''
    if (!file) return
    setError('')
    if (!SOURCE_IMAGE_TYPES.has(file.type)) {
      setError('Selecciona una foto JPG, PNG o WebP.')
      return
    }
    if (file.size > MAX_SOURCE_IMAGE_SIZE) {
      setError('La foto original no puede superar 10 MB.')
      return
    }
    setCropFile(file)
  }

  async function saveProfile() {
    setError('')
    setBusy(true)
    try {
      const saveError = await onSaveProfile(name.trim() || null, animations)
      if (saveError) setError(saveError)
      else {
        const zoneError = await onSaveTimeZone(nextTimeZone)
        if (zoneError) setError(zoneError)
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudieron guardar tus ajustes.')
    } finally {
      setBusy(false)
    }
  }

  function initials() {
    const source = name.trim() || displayName.trim() || email
    return source.slice(0, 1).toUpperCase() || 'U'
  }

  return (
    <>
      <div
        className="settings-backdrop"
        onMouseDown={(event) => {
          if (event.target === event.currentTarget && !cropFile) onClose()
        }}
      >
        <section
          aria-labelledby="profile-settings-title"
          aria-modal="true"
          className="settings-dialog"
          role="dialog"
        >
          <header className="settings-header">
            <div>
              <span className="eyebrow">PERFIL</span>
              <h2 id="profile-settings-title">Ajustes</h2>
            </div>
            <button aria-label="Cerrar ajustes" className="icon-button" onClick={onClose} type="button">×</button>
          </header>

          <div className="settings-content">
            <div className="profile-photo-section">
              {avatarUrl ? (
                <img alt="" className="profile-settings-avatar" src={avatarUrl} />
              ) : (
                <span className="profile-settings-avatar profile-settings-initials">{initials()}</span>
              )}
              <label className="secondary-button profile-photo-button">
                Cambiar foto
                <input
                  accept="image/jpeg,image/png,image/webp"
                  aria-label="Seleccionar foto de perfil"
                  disabled={!settingsReady || busy}
                  onChange={choosePhoto}
                  type="file"
                />
              </label>
              <small>Recorte cuadrado; se comprime antes de subirla.</small>
            </div>

            {!settingsReady && (
              <p className="settings-notice" role="status">
                Los ajustes de perfil requieren aplicar la migración
                {' '}<code>20261230234200_profile_settings.sql</code>.
                {settingsError && <span> Detalle: {settingsError}</span>}
              </p>
            )}

            <label className="settings-field">
              Nombre para mostrar <span className="optional">opcional</span>
              <input
                autoComplete="name"
                disabled={!settingsReady || busy}
                maxLength={80}
                onChange={(event) => setName(event.target.value)}
                value={name}
              />
            </label>

            <label className="settings-field">
              Zona horaria
              <select disabled={!settingsReady || busy} onChange={(event) => setNextTimeZone(event.target.value)} value={nextTimeZone}>
                {[timeZone, 'America/Mexico_City', 'America/Monterrey', 'America/Tijuana', 'America/Cancun', 'America/Bogota', 'America/Lima', 'America/Santiago', 'America/Argentina/Buenos_Aires', 'America/Los_Angeles', 'America/New_York', 'Europe/Madrid', 'Europe/London', 'UTC'].filter((zone, index, all) => all.indexOf(zone) === index).map((zone) => <option key={zone} value={zone}>{zone}</option>)}
              </select>
            </label>

            <label className="settings-field">
              Tema visual
              <select
                disabled={themeSaving}
                onChange={(event) => {
                  if (isThemeId(event.currentTarget.value)) {
                    setError('')
                    onThemeChange(event.currentTarget.value)
                  }
                }}
                value={theme}
              >
                {themes.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </label>

            <label className="settings-toggle">
              <input
                checked={animations}
                disabled={!settingsReady || busy}
                onChange={(event) => setAnimations(event.target.checked)}
                type="checkbox"
              />
              <span>
                <strong>Animaciones</strong>
                <small>Respeta también la preferencia de movimiento reducido del dispositivo.</small>
              </span>
            </label>

            {(error || settingsError) && (
              <p className="settings-error" role="alert">{error || settingsError}</p>
            )}

            <div className="settings-actions">
              <button
                className="primary-button"
                disabled={!settingsReady || busy}
                onClick={() => void saveProfile()}
                type="button"
              >
                {busy ? 'Guardando…' : 'Guardar ajustes'}
              </button>
              <button className="text-button danger-text" onClick={onSignOut} type="button">
                Cerrar sesión
              </button>
            </div>
            <section className="settings-extra">
              <h3>Contraseña</h3>
              <label className="settings-field">Nueva contraseña<input autoComplete="new-password" minLength={8} onChange={(event) => setPassword(event.target.value)} type="password" value={password} /></label>
              <label className="settings-field">Confirmar contraseña<input autoComplete="new-password" onChange={(event) => setPasswordConfirm(event.target.value)} type="password" value={passwordConfirm} /></label>
              <button className="secondary-button" disabled={busy || password.length < 8 || password !== passwordConfirm} onClick={() => { setBusy(true); void onChangePassword(password).then((message) => { setError(message ?? 'Contraseña actualizada.'); if (!message) { setPassword(''); setPasswordConfirm('') } }).finally(() => setBusy(false)) }} type="button">Cambiar contraseña</button>
            </section>
            <section className="settings-extra"><h3>Mis datos</h3><button className="secondary-button" disabled={busy} onClick={() => { setBusy(true); void onExportData().then((message) => setError(message ?? '')).finally(() => setBusy(false)) }} type="button">Exportar JSON</button></section>
          </div>
        </section>
      </div>

      {cropFile && (
        <AvatarCropDialog
          file={cropFile}
          onClose={() => setCropFile(null)}
          onSave={onSaveAvatar}
        />
      )}
    </>
  )
}

function AvatarCropDialog({
  file,
  onClose,
  onSave,
}: {
  file: File
  onClose: () => void
  onSave: (image: Blob) => Promise<string | null>
}) {
  const viewportRef = useRef<HTMLDivElement>(null)
  const imageRef = useRef<HTMLImageElement>(null)
  const dragRef = useRef<{
    pointerId: number
    startX: number
    startY: number
    offsetX: number
    offsetY: number
  } | null>(null)
  const [sourceUrl, setSourceUrl] = useState('')
  const [imageSize, setImageSize] = useState({ width: 0, height: 0 })
  const [cropSize, setCropSize] = useState(260)
  const [zoom, setZoom] = useState(1)
  const [offset, setOffset] = useState({ x: 0, y: 0 })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const url = URL.createObjectURL(file)
    setSourceUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [file])

  useEffect(() => {
    const viewport = viewportRef.current
    if (!viewport) return
    const observer = new ResizeObserver(([entry]) => setCropSize(entry.contentRect.width))
    observer.observe(viewport)
    return () => observer.disconnect()
  }, [])

  const baseScale = imageSize.width && imageSize.height
    ? Math.max(cropSize / imageSize.width, cropSize / imageSize.height)
    : 0
  const displayScale = baseScale * zoom
  const imageWidth = imageSize.width * displayScale
  const imageHeight = imageSize.height * displayScale

  useEffect(() => {
    if (!baseScale) return
    setOffset((current) => clampOffset(current, cropSize, imageSize, zoom))
  }, [baseScale, cropSize, imageSize, zoom])

  function beginDrag(event: PointerEvent<HTMLDivElement>) {
    if (!imageSize.width || busy) return
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      offsetX: offset.x,
      offsetY: offset.y,
    }
  }

  function moveCrop(event: PointerEvent<HTMLDivElement>) {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    setOffset(clampOffset({
      x: drag.offsetX + event.clientX - drag.startX,
      y: drag.offsetY + event.clientY - drag.startY,
    }, cropSize, imageSize, zoom))
  }

  function endDrag(event: PointerEvent<HTMLDivElement>) {
    if (dragRef.current?.pointerId === event.pointerId) dragRef.current = null
  }

  async function saveCrop() {
    const image = imageRef.current
    if (!image || !displayScale || busy) return
    setError('')
    setBusy(true)
    try {
      const sourceSize = cropSize / displayScale
      const centerX = image.naturalWidth / 2 - offset.x / displayScale
      const centerY = image.naturalHeight / 2 - offset.y / displayScale
      const sourceX = Math.max(0, Math.min(image.naturalWidth - sourceSize, centerX - sourceSize / 2))
      const sourceY = Math.max(0, Math.min(image.naturalHeight - sourceSize, centerY - sourceSize / 2))
      const canvas = document.createElement('canvas')
      canvas.width = 512
      canvas.height = 512
      const context = canvas.getContext('2d')
      if (!context) throw new Error('No se pudo preparar el recorte de la foto.')
      context.imageSmoothingQuality = 'high'
      context.drawImage(image, sourceX, sourceY, sourceSize, sourceSize, 0, 0, 512, 512)
      const compressed = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
          (blob) => blob ? resolve(blob) : reject(new Error('No se pudo comprimir la foto.')),
          'image/jpeg',
          0.82,
        )
      })
      const saveError = await onSave(compressed)
      if (saveError) setError(saveError)
      else onClose()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo guardar la foto.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      className="profile-crop-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onClose()
      }}
    >
      <section
        aria-labelledby="avatar-crop-title"
        aria-modal="true"
        className="profile-crop-dialog"
        role="dialog"
      >
        <header className="settings-header">
          <div>
            <span className="eyebrow">FOTO DE PERFIL</span>
            <h2 id="avatar-crop-title">Ajustar recorte</h2>
          </div>
          <button aria-label="Cerrar recorte" className="icon-button" disabled={busy} onClick={onClose} type="button">×</button>
        </header>
        <div
          className="avatar-crop-viewport"
          onPointerDown={beginDrag}
          onPointerMove={moveCrop}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          ref={viewportRef}
        >
          {sourceUrl && (
            <img
              alt="Vista previa de la foto"
              draggable={false}
              onError={() => setError('No se pudo abrir la foto seleccionada.')}
              onLoad={(event) => setImageSize({
                width: event.currentTarget.naturalWidth,
                height: event.currentTarget.naturalHeight,
              })}
              ref={imageRef}
              src={sourceUrl}
              style={{
                height: imageHeight,
                transform: `translate(calc(-50% + ${offset.x}px), calc(-50% + ${offset.y}px))`,
                width: imageWidth,
              }}
            />
          )}
        </div>
        <label className="avatar-zoom-control">
          Zoom
          <input
            max="3"
            min="1"
            onChange={(event) => setZoom(Number(event.target.value))}
            step="0.01"
            type="range"
            value={zoom}
          />
        </label>
        <p className="crop-instructions">Arrastra la foto para ajustar el encuadre.</p>
        {error && <p className="settings-error" role="alert">{error}</p>}
        <div className="settings-actions">
          <button className="secondary-button" disabled={busy} onClick={onClose} type="button">Cancelar</button>
          <button
            className="primary-button"
            disabled={busy || !imageSize.width}
            onClick={() => void saveCrop()}
            type="button"
          >
            {busy ? 'Guardando…' : 'Usar esta foto'}
          </button>
        </div>
      </section>
    </div>
  )
}

function clampOffset(
  offset: { x: number; y: number },
  size: number,
  image: { width: number; height: number },
  zoom: number,
) {
  if (!image.width || !image.height) return { x: 0, y: 0 }
  const scale = Math.max(size / image.width, size / image.height) * zoom
  const maxX = Math.max(0, (image.width * scale - size) / 2)
  const maxY = Math.max(0, (image.height * scale - size) / 2)
  return {
    x: Math.max(-maxX, Math.min(maxX, offset.x)),
    y: Math.max(-maxY, Math.min(maxY, offset.y)),
  }
}
