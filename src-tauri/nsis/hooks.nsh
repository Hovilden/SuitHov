; Hooks del instalador NSIS de SuitHov.
;
; Al actualizar sobre una instalación anterior el ejecutable conserva la misma
; ruta (%LOCALAPPDATA%\SuitHov\suithov.exe). Windows puede seguir mostrando en
; la barra de tareas o en el Explorador el icono cacheado de la versión previa;
; avisamos al shell con SHChangeNotify para que refresque el icono del
; ejecutable y el de los accesos directos en cuanto termina la instalación.

!macro NSIS_HOOK_POSTINSTALL
  System::Call 'shell32::SHChangeNotify(i 0x00002000, i 0x0005, w "$INSTDIR\suithov.exe", p 0)'
  System::Call 'shell32::SHChangeNotify(i 0x00008000, i 0, p 0, p 0)'
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  System::Call 'shell32::SHChangeNotify(i 0x00008000, i 0, p 0, p 0)'
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend
