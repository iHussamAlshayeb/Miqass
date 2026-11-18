const express = require("express");
const { protect } = require("../middlewares/authMiddleware");
const {
  getOnboarding,
  saveSalon,
  saveHours,
  saveTeam,
  saveServices,
  completeOnboarding,
} = require("../controllers/onboardingController");

const router = express.Router();
router.use(protect);

router.get("/", getOnboarding);
router.put("/salon", saveSalon);
router.put("/hours", saveHours);
router.put("/team", saveTeam);
router.put("/services", saveServices);
router.post("/complete", completeOnboarding);

module.exports = router;
