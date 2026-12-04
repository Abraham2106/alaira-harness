# WP02 — El degradado aplicado ya es Alaira

Fecha: 2026-11-01, 06:45. Sesión Hola, `http://127.0.0.1:3080/`.

En el elemento `body`, el token `--dsw-gradient-onboarding-blue-stops` vale `#cc785c 18.75%, #d4a27f 51.78%, #ebd9bc 86.252%, #cc785c`. No contiene `#3964fe`. El acento de onboarding es `#d4a27f`, el fondo `#191919` y el botón primario `#d4a27f`.

De 163 hojas, una regla todavía contiene `#3964fe` (`onboarding.css`) y dos contienen `#cc785c`. La regla azul no gana la cascada.

2.1 pasa de 96% a 98%. El paquete 2 pasa de 96% a 97%: (98+95)/2 = 96,5. El ponderado pasa de 86,3% a 86,4%. Sigue sin perfil limpio y el archivo de respaldo conserva el azul.
