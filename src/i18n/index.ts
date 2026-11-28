import i18n from 'i18next'
import ptBR from './pt-BR.json'

void i18n.init({
  resources: { 'pt-BR': { translation: ptBR } },
  lng: 'pt-BR',
  fallbackLng: 'pt-BR',
  interpolation: { escapeValue: false },
  initAsync: false,
})

export const t = i18n.t.bind(i18n)

declare module 'i18next' {
  interface CustomTypeOptions {
    resources: { translation: typeof ptBR }
  }
}
