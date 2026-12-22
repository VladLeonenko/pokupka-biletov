import { createTheme } from '@mui/material/styles';

// Nested under the administrator layout. Public pages keep their own theme.
export function sectionTheme(mode: 'light' | 'dark') {
  const dark = mode === 'dark';
  const ink = dark ? '#faf9f6' : '#20201e';
  const muted = dark ? '#bcb9b2' : '#69665f';
  const primary = dark ? '#ffc734' : '#815300';
  const selected = dark ? '#ffbc001f' : '#ffbd0029';
  const border = dark ? '#ffefc81e' : '#3c30151a';
  const paper = dark ? '#262624' : '#fffefb';
  const soft = dark ? '#ffffff09' : '#ffffff80';
  return createTheme({
    palette: {
      mode,
      primary: { main: primary, contrastText: dark ? '#191918' : '#fff' },
      text: { primary: ink, secondary: muted },
      background: { default: dark ? '#111112' : '#f8f6f1', paper },
      divider: border,
      action: { selected, hover: dark ? '#ffffff0d' : '#8153000a' },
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
        styleOverrides: { paper: { '&&': { backgroundColor: paper + ' !important', borderRadius: 22 } } },
      },
      MuiButton: {
        defaultProps: { disableElevation: true },
        styleOverrides: {
          root: { borderRadius: 11, textTransform: 'none', minHeight: 36 },
          containedPrimary: {
            '&:not(.Mui-disabled)': {
              color: '#191815 !important',
              background: 'linear-gradient(115deg,#ffcf42,#ffbb00)',
              boxShadow: 'inset 0 1px 0 #ffffff35,0 5px 16px #ab740015',
              '&:hover': { background: 'linear-gradient(115deg,#ffd859,#ffb300)' },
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
            backgroundColor: dark ? '#2c2b27' : '#f8f5ed',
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
