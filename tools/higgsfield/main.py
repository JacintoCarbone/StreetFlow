"""Ejemplo: Seedance 2.5 (texto a video) con el SDK oficial de Higgsfield.

Credenciales: HF_KEY="key-id:key-secret" en .env.local (ignorado por Git) o en el
entorno. Se usan solo del lado servidor; este script nunca las imprime.

    python -m venv .venv && .venv/bin/pip install -r requirements.txt
    .venv/bin/python main.py

AVISO: cada ejecucion exitosa es una generacion facturable.
"""
import sys
from pathlib import Path

import higgsfield_client
from dotenv import load_dotenv

MODEL = "bytedance/seedance-2.5/text-to-video"
ARGUMENTS = {
    "prompt": "A cinematic scene at sunset",
    "duration": 5,
    "resolution": "720p",
    "aspect_ratio": "16:9",
}

# .env.local en la raiz del repo (dos niveles arriba) o junto a este archivo.
HERE = Path(__file__).resolve().parent
for env_file in (HERE / ".env.local", HERE.parent.parent / ".env.local"):
    if env_file.is_file():
        load_dotenv(env_file)

terminal = {"status": None}


def on_update(status) -> None:
    name = type(status).__name__
    terminal["status"] = name
    print(f"estado: {name}", flush=True)


def main() -> int:
    try:
        result = higgsfield_client.subscribe(
            MODEL,
            arguments=ARGUMENTS,
            on_enqueue=lambda rid: print(f"encolado: {rid}", flush=True),
            on_queue_update=on_update,
        )
    except higgsfield_client.CredentialsMissedError:
        print("ERROR: falta HF_KEY (formato key-id:key-secret) en .env.local o en el entorno.", file=sys.stderr)
        return 2
    except higgsfield_client.InsufficientCreditsError:
        print("ERROR: creditos insuficientes en la cuenta de Higgsfield.", file=sys.stderr)
        return 3
    except higgsfield_client.HiggsfieldClientError as exc:
        print(f"ERROR de la API de Higgsfield: {exc}", file=sys.stderr)
        return 1

    # subscribe() devuelve el JSON final incluso si el request termino mal.
    status = terminal["status"]
    if status in ("Failed", "Cancelled", "NSFW"):
        motivo = {"Failed": "fallo", "Cancelled": "fue cancelado", "NSFW": "fue bloqueado por moderacion"}[status]
        print(f"ERROR: la generacion {motivo}. No hay video.", file=sys.stderr)
        return 4

    url = (result.get("video") or {}).get("url") if isinstance(result, dict) else None
    if status != "Completed" or not url:
        print("ERROR: el request no termino como 'completed' con una URL de video.", file=sys.stderr)
        return 5

    print(f"video: {url}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
