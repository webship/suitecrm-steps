@must-fail @no-token
Feature: An API request that gets no answer
  Run by tests/check-no-token.js only, against a stand-in site that hands out a token and then drops the connection of
  the API request: the failure must name what failed, and no output, report or message may hold the token.

  Scenario: The site drops the API request
    Given there is a case "Webship test no token"
