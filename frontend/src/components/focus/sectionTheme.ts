import { createTheme } from '@mui/material/styles';

// Nested under the administrator layout. Public pages keep their own theme.
export function sectionTheme(mode: 'light' | 'dark') {
  const dark = mode === 'dark';
  const ink = dark ? '#faf9f6' : '#20201e';
  const muted = dark ? '#bcb9b2' : '#69665f';
  const primary = dark ? '#ff9566' : '#a33108';
  const selected = dark ? '#ff672a1f' : '#ff661e29';
  const border = dark ? '#ffefc81e' : '#3c30151a';
  const paper = dark ? '#262624' : '#fffefb';
  const soft = dark ? '#ffffff09' : '#ffffff80';
  return createTheme({
    palette: {
      mode,
      primary: { main: primary, contrastText: dark ? '#191918' : '#fff' },
      text: { primary: ink, secondary: muted },
      background: { default: dark ? '#111112' : '#faf7f5', paper },
      divider: border,
      action: { selected, hover: dark ? '#ffffff0d' : '#a331080a' },
    },
    typography: {
      fontFamily: 'PcGeo, Arial, sans-serif',
      fontSize: 14,
      body1: { fontSize: '0.92rem', lineHeight: 1.55 },
      body2: { fontSize: '0.85rem', lineHeight: 1.55 },
      h4: { fontSize: 'clamp(25px,2.4vw,35px)', letterSpacing: '-.04em' },
      h5: { fontSize: 'clamp(22px,2vw,29px)', letterSpacing: '-.035em' },
      h6: { fontSize: '1.1rem', letterSpacing: '-.025em' },
      button: { textTransform: 'none', fontWeight: 500, letterSpacing: '-.01em' },
    },
    components: {
      MuiPaper: { styleOverrides: { root: { backgroundImage: 'none' }, rounded: { borderRadius: 18 } } },
      MuiDialog: {
        styleOverrides: {
          paper: {
            '&&': {
              backgroundColor: paper + ' !important', borderRadius: 22,
              border: '1px solid ' + border, boxShadow: '0 24px 80px #00000038',
              '@media (max-width:600px)': {
                margin: 10, width: 'calc(100% - 20px)', maxHeight: 'calc(100dvh - 20px)',
                borderRadius: 18,
              },
            },
          },
        },
      },
      MuiDialogTitle: {
        styleOverrides: {
          root: {
            '&&': {
              color: ink, fontWeight: 620, fontSize: 20, lineHeight: 1.3,
              padding: '22px 24px', overflowWrap: 'anywhere',
              background: 'linear-gradient(110deg,' + selected + ', transparent)',
              borderBottom: '1px solid ' + border,
              '@media (max-width:600px)': { padding: '16px', fontSize: 18 },
            },
          },
        },
      },
      MuiDialogContent: {
        styleOverrides: {
          root: {
            '&&&': {
              padding: '24px', overscrollBehavior: 'contain', overflowWrap: 'anywhere',
              '@media (max-width:600px)': { padding: '20px 16px' },
            },
            '& > *': { flexShrink: 0, minWidth: 0 },
            '& .bvFields': {
              display: 'grid', alignItems: 'start', gap: 16, minWidth: 0,
              gridTemplateColumns: 'repeat(2,minmax(0,1fr))',
              '@media (max-width:600px)': { gridTemplateColumns: 'minmax(0,1fr)' },
            },
            '& .bvFields > *': { minWidth: 0, margin: 0 },
            '& .bvGroupLabel': {
              color: primary, fontWeight: 600, fontSize: 14, margin: 0, paddingTop: 4,
              gridColumn: '1/-1',
            },
            '& .MuiFormHelperText-root': { marginLeft: 3, marginRight: 0 },
            '& .MuiTable-root': { fontVariantNumeric: 'tabular-nums' },
          },
        },
      },
      MuiDialogActions: {
        styleOverrides: {
          root: {
            borderTop: '1px solid ' + border, padding: '14px 22px', gap: 8,
            flexWrap: 'wrap', background: soft,
            '& > :not(:first-of-type)': { marginLeft: 0 },
            '@media (max-width:600px)': {
              padding: '12px', '& .MuiButton-root': { flexGrow: 1, minHeight: 42 },
            },
          },
        },
      },
      MuiPopover: {
        styleOverrides: { paper: { backgroundColor: paper, border: '1px solid ' + border,
          borderRadius: 16, boxShadow: '0 14px 52px #00000025' } },
      },
      MuiMenu: { styleOverrides: { list: { padding: 6 } } },
      MuiMenuItem: {
        styleOverrides: {
          root: { minHeight: 40, borderRadius: 10, whiteSpace: 'normal', overflowWrap: 'anywhere',
            '&.Mui-selected': { color: primary, backgroundColor: selected } },
        },
      },
      MuiButton: {
        defaultProps: { disableElevation: true },
        styleOverrides: {
          root: { borderRadius: 11, textTransform: 'none', minHeight: 36 },
          containedPrimary: {
            '&:not(.Mui-disabled)': {
              color: '#191815 !important',
              background: 'linear-gradient(115deg,#ff9652,#ff692e)',
              boxShadow: 'inset 0 1px 0 #ffffff35,0 5px 16px #d84b1415',
              '&:hover': { background: 'linear-gradient(115deg,#ffab74,#ff6527)' },
            },
          },
          outlinedPrimary: { borderColor: border, backgroundColor: soft },
        },
      },
      MuiOutlinedInput: {
        styleOverrides: {
          root: {
            backgroundColor: soft,
            borderRadius: 12,
            '&:hover .MuiOutlinedInput-notchedOutline': { borderColor: primary },
          },
          notchedOutline: { borderColor: border },
        },
      },
      MuiTabs: {
        styleOverrides: {
          root: {
            borderRadius: 15,
            padding: 5,
            minHeight: 44,
            background: soft,
            boxShadow: 'inset 0 0 0 1px ' + border,
          },
          indicator: { display: 'none' },
        },
      },
      MuiTab: {
        styleOverrides: {
          root: {
            minHeight: 36,
            minWidth: 64,
            padding: '8px 14px',
            borderRadius: 11,
            fontSize: 13,
            textTransform: 'none',
            color: muted,
            '&.Mui-selected': { color: primary, background: selected },
          },
        },
      },
      MuiTableCell: {
        styleOverrides: {
          root: { borderBottomColor: border, padding: '14px 16px' },
          head: {
            fontSize: 12,
            fontWeight: 550,
            color: muted,
            backgroundColor: dark ? '#2c2b27' : '#fbf3ef',
          },
          body: { fontSize: 13 },
        },
      },
      MuiTableRow: { styleOverrides: { root: { '&:last-child td': { borderBottom: 0 } } } },
      MuiTooltip: { styleOverrides: { tooltip: { borderRadius: 9, padding: '7px 12px', fontSize: 12 } } },
      MuiListItemButton: {
        styleOverrides: { root: { borderRadius: 11, '&.Mui-selected': { backgroundColor: selected } } },
      },
      MuiButtonBase: {
        styleOverrides: {
          root: { '&.Mui-focusVisible': { outline: '2px solid ' + primary, outlineOffset: -2 } },
        },
      },
    },
  });
}
