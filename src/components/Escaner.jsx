// Lector de código de barras con la cámara del celular.
// 1) BarcodeDetector nativo (Chrome/Android) · 2) ZXing en JavaScript (resto de navegadores).
// Todo corre en el dispositivo: funciona sin señal dentro del túnel.
// La cámara requiere HTTPS (o localhost): desde una IP de red local en http el navegador la bloquea.
import { useEffect, useRef, useState } from 'react';

const FORMATOS = ['code_128', 'ean_13', 'itf', 'code_39', 'qr_code', 'data_matrix'];

export default function Escaner({ onLeer, activo, onCerrar }) {
  const video = useRef();
  const [error, setError] = useState('');
  const [motor, setMotor] = useState('');
  const ultimo = useRef({ cod: '', t: 0 });

  useEffect(() => {
    if (!activo) return;
    let stop = () => {}, vivo = true;
    const emitir = (txt) => {
      const now = Date.now();
      if (txt === ultimo.current.cod && now - ultimo.current.t < 2500) return; // evita lecturas repetidas del mismo código
      ultimo.current = { cod: txt, t: now };
      onLeer(txt);
    };
    (async () => {
      if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
        setError('La cámara solo funciona con HTTPS o en localhost. Use el ingreso manual o abra la app publicada (https).');
        return;
      }
      try {
        let nativos = [];
        if ('BarcodeDetector' in window) {
          try { nativos = (await window.BarcodeDetector.getSupportedFormats()).filter((f) => FORMATOS.includes(f)); } catch { nativos = []; }
        }
        if (nativos.length) {
          const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 } }, audio: false });
          if (!vivo) { stream.getTracks().forEach((t) => t.stop()); return; }
          video.current.srcObject = stream;
          await video.current.play();
          setMotor('nativo');
          const det = new window.BarcodeDetector({ formats: nativos });
          let raf;
          const loop = async () => {
            if (!vivo) return;
            try { const r = await det.detect(video.current); if (r[0]?.rawValue) emitir(r[0].rawValue); } catch { /* cuadro no listo */ }
            raf = setTimeout(loop, 180);
          };
          loop();
          stop = () => { clearTimeout(raf); stream.getTracks().forEach((t) => t.stop()); };
        } else {
          const { BrowserMultiFormatReader } = await import('@zxing/browser');
          const reader = new BrowserMultiFormatReader();
          const ctrl = await reader.decodeFromConstraints({ video: { facingMode: 'environment' } }, video.current, (res) => { if (res) emitir(res.getText()); });
          setMotor('zxing');
          stop = () => ctrl.stop();
          if (!vivo) stop();
        }
      } catch (e) {
        setError(e?.name === 'NotAllowedError' ? 'Permiso de cámara denegado. Habilítelo en el navegador.' : 'No se pudo abrir la cámara: ' + (e?.message || e));
      }
    })();
    return () => { vivo = false; stop(); };
  }, [activo, onLeer]);

  if (!activo) return null;
  return (
    <div className="escaner">
      {error ? <div className="aviso err">{error}</div> : (
        <div className="escaner-v">
          <video ref={video} playsInline muted />
          <div className="escaner-guia" aria-hidden />
          <small>{motor ? `Apunte a la etiqueta del pallet · lector ${motor}` : 'Abriendo cámara…'}</small>
        </div>
      )}
      <button className="btn" onClick={onCerrar}>Cerrar cámara</button>
    </div>
  );
}
