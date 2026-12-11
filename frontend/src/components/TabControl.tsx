import { useState, ChangeEvent } from "react";
import {
  Box,
  Grid,
  Tab,
  Tabs,
  Typography,
} from "@mui/material";

interface TabsProps {
  index: number;
  value: number;
  children?: JSX.Element;
}

function TabPanel(props: TabsProps) {
  const { children, value, index, ...other } = props;
  return (
    <div
      role="tabpanel"
      hidden={value !== index}
      id={`tabpanel-${index}`}
      key={`tabpanel-${index}`}
      style={{ height: window.innerHeight - 120 + "px" }}
      aria-labelledby={`tab-${index}`}
      {...other}
    >
      {value === index && (
        <Box sx={{
          p: 1
        }}>
          <Typography component="span">{children}</Typography>
        </Box>
      )}
    </div>
  );
}

interface TabControlProps {
  tabNames: string[];
  children?: JSX.Element | JSX.Element[];
  timerComponent?: JSX.Element;
}

export default function TabControl(props: TabControlProps): JSX.Element {
  const [value, setValue] = useState(0);

  const handleChange = (_event: ChangeEvent<unknown>, newValue: number) => {
    setValue(newValue);
  };

  return (
    <>
      <Grid
        container
        direction="row"
        sx={{
          justifyContent: "flex-end",
          alignItems: "center"
        }}>
        <Tabs value={value} onChange={handleChange} aria-label="tabs">
          {props.tabNames.map((name) => (
            <Tab label={name} key={name} />
          ))}
        </Tabs>
        <Box sx={{ mx: "auto " }} />
        <Grid item sx={{ flexGrow: 1, textAlign: "center" }}>
          {props.timerComponent && props.timerComponent}
        </Grid>
      </Grid>

      {Array.isArray(props.children) &&
        props.children.map((child, index) => (
          <TabPanel value={value} index={index} key={index}>
            {child}
          </TabPanel>
        ))}
    </>
  );
}
