# Permission checks live in database functions that only the server can call

Every read and write goes through a `meet_` function that takes who is asking and decides. That puts the rules in one place, makes changes like "start this class once" safe when two requests arrive together, and lets the tests run the real rules. The alternative, row-level security used from the browser as Connect does, would have let browsers see things they shouldn't, such as the video room's id.
