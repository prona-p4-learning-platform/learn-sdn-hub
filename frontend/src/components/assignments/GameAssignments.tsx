import {
  Button,
  List,
  ListItem,
  ListItemText,
  Typography,
} from "@mui/material";
import SportsEsportsIcon from "@mui/icons-material/SportsEsports";
import { useNavigate } from "react-router";

import { t } from "../../automata/i18n/t";
import { Assignment } from "../../hooks";

type Props = {
  assignments: Assignment[];
};

// game assignments (#163): nothing to deploy, submit or grade; "Play" opens
// the game view /game/:assignment
const GameAssignments = ({ assignments }: Props): JSX.Element | null => {
  const navigate = useNavigate();

  if (assignments.length === 0) {
    return null;
  }

  return (
    <div className="group-game">
      <Typography variant="h6" sx={{ mt: 3, mb: 1 }}>
        {t("assignments.games")}
      </Typography>
      <List disablePadding>
        {assignments.map((item) => (
          <ListItem
            key={item.name}
            divider
            secondaryAction={
              <Button
                variant="contained"
                color="secondary"
                startIcon={<SportsEsportsIcon />}
                onClick={() =>
                  void navigate(`/game/${encodeURIComponent(item.name)}`)
                }
              >
                {t("assignments.play")}
              </Button>
            }
          >
            <ListItemText primary={item.name} />
          </ListItem>
        ))}
      </List>
    </div>
  );
};

export default GameAssignments;
