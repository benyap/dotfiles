# Track user preferences, including whether to launch at login. Leave status
# item positions, macOS login item registration, and migration flags alone.
HIDDENBAR_DOMAIN=com.dwarvesv.minimalbar
HIDDENBAR_SETTINGS='alwaysHiddenSectionEnabled bool
areSeparatorsHidden bool
arrowStyle string
hoverToExpand bool
isAutoHide bool
isAutoStart bool
numberOfSecondForAutoHide float
revealOnEmptyClickEnabled bool
revealOnScrollEnabled bool
revealOnShakeEnabled bool
rightClickAction string
stealthExpandIconEnabled bool
useFullStatusBarOnExpandEnabled bool'

hiddenbar_valid_value() {
    case "$1" in
        bool) [[ $2 == true || $2 == false ]] ;;
        float) [[ $2 =~ ^[0-9]+(\.[0-9]+)?$ ]] ;;
        string) [[ $2 =~ ^[[:alpha:]][[:alnum:]_-]*$ ]] ;;
        *) return 1 ;;
    esac
}
