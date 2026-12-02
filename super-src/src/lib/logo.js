// Logo: primero busca /logo.jpeg en el hosting; si no está, usa el que quedó en Base44;
// si tampoco carga, se oculta.
export const LOGO = '/logo.svg';
export const logoOnError = (e) => {
  const img = e.currentTarget;
  img.style.display = 'none';
};
