// Saludo de María (llamadas entrantes). El servidor decide la primera pregunta, según si ya conoce a quien llama,
// y Retell la dice en el mensaje inicial con {{pregunta_inicial}}. Así el nombre es siempre lo primero: cuando lo
// decidía la IA con su prompt, a veces se lo saltaba (llamadas del 14 y 15/12/2026).
import { isNameRefused, pickName } from "./leadData";

const PIDE_NOMBRE = "¿Me dice su nombre, por favor?";

const TRATAMIENTO = /^(d|dª|dña|don|doña|sr|sra|srta|señor|señora)\.?$/i;
const MARIA_ABREVIADO = /^m(ª|\.ª)\.?$/i;
// Solo letras latinas (con tildes), guion o apóstrofo, y al menos dos: ni iniciales, ni teléfonos, ni correos.
const NOMBRE = /^[A-Za-zÀ-ÖØ-öø-ɏ][A-Za-zÀ-ÖØ-öø-ɏ'’-]*[A-Za-zÀ-ÖØ-öø-ɏ]$/;

function conMayuscula(palabra: string): string {
  return palabra.toLocaleLowerCase("es").replace(/(^|-)([a-zß-öø-ɏ])/g, (_, antes: string, letra: string) => antes + letra.toLocaleUpperCase("es"));
}

// «laura gómez» → «Laura». Cadena vacía si lo guardado no es un nombre que se pueda decir en voz alta.
export function nombreDePila(nombre: string | null | undefined): string {
  const real = pickName(nombre);
  if (!real || isNameRefused(real)) return "";
  const primera = real.split(/\s+/).find((palabra) => !TRATAMIENTO.test(palabra)) ?? "";
  if (MARIA_ABREVIADO.test(primera)) return "María";
  return NOMBRE.test(primera) ? conMayuscula(primera) : "";
}

export function preguntaInicial(nombre: string | null | undefined): string {
  const pila = nombreDePila(nombre);
  return pila ? `¿Hablo con ${pila}?` : PIDE_NOMBRE;
}

type Contacto = { phone: string; name?: string | null; email?: string | null; summary?: string | null };

// Variables de la llamada entrante. Van siempre todas: si falta una, el agente vería «{{variable}}» sin sustituir.
export function variablesEntrantes({ phone, name, email, summary }: Contacto) {
  return { name: name ?? "", phone, email: email ?? "", summaryCase: summary ?? "", pregunta_inicial: preguntaInicial(name) };
}
