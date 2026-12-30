/**
 * Everyday names for the people in a story. A few hundred of each is plenty: the generator picks a
 * first and a last name apart, so these make over half a million people.
 *
 * They ship with the app, so this is a short list, not a census. `common-names.test.ts` checks that
 * each one is a real name. Names that suit anyone, like Jordan, are in both first-name lists.
 */
const list = (names: string): string[] => names.trim().split(/\s+/);

export const FEMALE_FIRST_NAMES = list(`
  Abigail Ada Adriana Agnes Aisha Alana Alejandra Alexandra Alexis Alice Alicia Alina Allison Alma Alyssa
  Amanda Amara Amber Amelia Amina Amy Ana Andrea Angel Angela Angelica Anita Ann Anna Annabelle Anne Annette
  Annie Antonia April Ariana Ariel Ashley Athena Audrey Autumn Ava Avery Bailey Barbara Beatrice Belinda
  Bella Bernadette Beth Bethany Bianca Bonnie Brenda Briana Bridget Brittany Brooke Cameron Camila Camille
  Candace Cara Carla Carmen Carol Caroline Carolyn Carrie Casey Cassandra Catherine Cecilia Celeste Celia
  Charlotte Chelsea Cheyenne Chloe Christina Christine Cindy Claire Clara Clarissa Claudia Colleen Cora
  Corinne Courtney Crystal Cynthia Daisy Dakota Dana Daniela Danielle Daphne Deanna Deborah Delia Delilah
  Denise Desiree Diana Diane Dina Dominique Donna Dora Doris Dorothy Edith Eileen Elaine Eleanor Elena Elise
  Eliza Elizabeth Ella Ellen Eloise Elsa Emilia Emily Emma Erica Erin Esmeralda Esperanza Estella Esther Eva
  Evelyn Faith Fatima Felicia Fiona Flora Florence Frances Francesca Gabriela Gabrielle Gemma Genesis
  Genevieve Georgia Gianna Gina Giselle Gloria Grace Greta Gretchen Guadalupe Gwendolyn Hailey Haley Hannah
  Harriet Hayden Hayley Hazel Heather Heidi Helen Helena Holly Hope Imani Ingrid Irene Iris Isabel Isabella
  Ivy Jacqueline Jada Jamie Jamila Jane Janelle Janet Janice Jasmine Jeanette Jenna Jennifer Jessica Jillian
  Joanna Jocelyn Jordan Josephine Joy Joyce Judith Julia Juliana Julie Juliet June Kaitlyn Karen Karina Kate
  Katelyn Katherine Kathleen Katie Kayla Keisha Kelly Kendall Kendra Kiara Kimberly Kirsten Kristen Kylie
  Lana Lara Latoya Laura Lauren Leah Leila Lena Leslie Leticia Lillian Lily Linda Lisa Liza Logan Lola
  Lorena Louise Lucia Lucy Lydia Mabel Mackenzie Madeline Madison Maggie Makayla Malia Mallory Mara Margaret
  Maria Mariah Mariana Marie Marilyn Marina Marisol Marissa Martha Mary Matilda Maureen Maya Megan Melanie
  Melissa Mercedes Meredith Mia Michelle Mira Miranda Miriam Molly Monica Morgan Nadia Nancy Naomi Natalia
  Natalie Natasha Nia Nicole Nina Noelle Nora Norma Olivia Paige Pamela Parker Patricia Paula Penelope
  Peyton Phoebe Priscilla Priya Quinn Rachel Ramona Raquel Rebecca Reese Regina Renee Rhonda Riley Rita
  Roberta Rosa Rosalie Rose Rosemary Rowan Roxanne Ruby Ruth Sabrina Sadie Sally Samantha Sandra Sara Sarah
  Savannah Selena Serena Shannon Sharon Sheila Shelby Shirley Sierra Silvia Simone Skyler Sofia Sonia Sophia
  Sophie Stella Stephanie Susan Sylvia Tabitha Tamara Tania Tatiana Taylor Teresa Tessa Thelma Tiffany Tina
  Trinity Uma Valentina Valerie Vanessa Vera Veronica Victoria Violet Virginia Vivian Wanda Wendy Whitney
  Willow Ximena Yasmin Yesenia Yolanda Yvette Yvonne Zoe
`);

export const MALE_FIRST_NAMES = list(`
  Aaron Abdul Abel Abraham Adam Adrian Ahmed Aidan Alan Albert Alberto Alejandro Alexander Alexis Alfonso
  Alfred Ali Allen Alonzo Alvin Amir Anderson Andre Andres Andrew Angel Angelo Anthony Antonio Armando
  Arthur Arturo Asher Austin Avery Bailey Barry Beau Benjamin Bernard Blake Bradley Brady Brandon Brendan
  Brent Brett Brian Bruce Bryan Bryce Byron Caleb Calvin Cameron Carl Carlos Carlton Carter Casey Cedric
  Cesar Chad Charles Chase Chester Christian Christopher Clarence Clark Clayton Clifford Clinton Clyde Cody
  Colby Cole Colin Conner Connor Conrad Cooper Corey Craig Curtis Cyrus Dakota Dale Dalton Damian Damon
  Daniel Dante Darius Darnell Darrell Darren Darryl David Dean Demetrius Dennis Derek Derrick Desmond Devin
  Devon Diego Dominic Donald Donovan Douglas Drew Duane Duncan Dustin Dwayne Dwight Dylan Earl Edgar Eduardo
  Edward Edwin Eli Elias Elijah Elliott Emanuel Emilio Emmanuel Enrique Eric Ernest Ernesto Esteban Ethan
  Eugene Evan Everett Ezekiel Ezra Fabian Felipe Felix Fernando Finn Floyd Francisco Frank Franklin Fred
  Frederick Gabriel Garrett Gary Gavin Gene George Gerald Gerardo Gilbert Glenn Gordon Graham Grant Gregory
  Griffin Guillermo Gustavo Harold Harrison Harry Harvey Hassan Hayden Hector Henry Herbert Herman Howard
  Hugh Hugo Ian Ibrahim Ignacio Isaac Isaiah Ismael Israel Ivan Jack Jackson Jacob Jake Jamal James Jamie
  Jared Jason Jasper Javier Jay Jeffery Jeffrey Jeremiah Jeremy Jermaine Jerome Jerry Jesse Jesus Jimmy
  Joaquin Joel John Johnathan Johnny Jonah Jonathan Jordan Jorge Jose Joseph Joshua Josiah Juan Julian Julio
  Julius Justin Karl Keith Kendall Kenneth Kevin Khalil Kirk Kurt Kyle Lamar Lance Larry Lawrence Leo Leon
  Leonard Leonardo Leonel Leroy Levi Lewis Liam Lincoln Lloyd Logan Lorenzo Louis Lucas Luis Luke Luther
  Malcolm Malik Manuel Marco Marcos Marcus Mario Mark Marshall Martin Marvin Mason Mateo Matthew Maurice Max
  Maximilian Maxwell Melvin Micah Michael Miguel Miles Milo Mitchell Mohamed Mohammed Moises Morgan Morris
  Moses Nathan Nathaniel Neil Nelson Nicholas Nicolas Noah Noel Nolan Norman Oliver Omar Orlando Oscar Otis
  Owen Pablo Parker Patrick Paul Pedro Perry Peter Peyton Philip Phillip Preston Quentin Quincy Quinn Rafael
  Ralph Ramon Randall Raul Raymond Reese Reginald Rene Ricardo Richard Rick Riley Robert Roberto Roderick
  Rodney Rodrigo Roger Roland Roman Ronald Rory Ross Rowan Roy Ruben Rudy Russell Ryan Salvador Samir Samuel
  Santiago Saul Scott Sean Sebastian Sergio Seth Shane Shawn Sheldon Silas Simon Skyler Solomon Spencer
  Stanley Stefan Stephen Sterling Steven Stuart Tariq Taylor Terrance Terrell Thaddeus Theodore Thomas
  Timothy Tobias Todd Tomas Tony Travis Trevor Tristan Troy Tyler Tyrone Ulysses Vernon Vicente Victor
  Vincent Wade Walker Wallace Walter Warren Wayne Wesley Wilfredo William Winston Wyatt Xavier Yusuf Zachary
  Zane
`);

export const LAST_NAMES = list(`
  Abbott Abrams Acevedo Acosta Adams Adkins Aguilar Aguirre Ahmed Albert Alexander Alfaro Ali Allen Allison
  Alvarado Alvarez Anderson Andrade Andrews Anthony Aponte Archer Arellano Arias Armstrong Arnold Arroyo
  Arthur Ashley Atkins Atkinson Austin Avery Avila Ayala Ayers Bailey Baird Baker Baldwin Ball Ballard Banks
  Barajas Barber Barker Barlow Barnes Barnett Barr Barrera Barrett Barron Barry Bartlett Barton Bass Bates
  Bauer Baxter Beach Bean Beard Beasley Beck Becker Bell Beltran Bender Benitez Benjamin Bennett Benson
  Bentley Benton Berg Berger Bernard Bernstein Berry Best Bird Bishop Black Blackburn Blackwell Blair Blake
  Blanchard Blankenship Blevins Bolton Bond Bonilla Booker Boone Booth Bowen Bowers Bowman Boyd Boyer Boyle
  Bradford Bradley Bradshaw Brady Branch Brandt Braun Bray Brennan Brewer Bridges Briggs Bright Britt Brock
  Brooks Brown Browning Bruce Bryan Bryant Buchanan Buck Buckley Bullock Burch Burgess Burke Burnett Burns
  Burton Bush Butler Byers Byrd Cabrera Cain Calderon Caldwell Calhoun Callahan Camacho Cameron Campbell
  Campos Cannon Cantrell Cantu Cardenas Carey Carlson Carney Carpenter Carr Carrillo Carroll Carson Carter
  Carver Case Casey Cash Castaneda Castillo Castro Cervantes Chambers Chan Chandler Chaney Chang Chapman
  Charles Chase Chavez Chen Cherry Christensen Christian Chu Chung Church Cisneros Clark Clarke Clay Clayton
  Clements Cline Cobb Cochran Coffey Cohen Cole Coleman Collier Collins Combs Compton Conley Conner Conrad
  Contreras Conway Cook Cooke Cooley Cooper Copeland Cordova Correa Cortes Cortez Costa Cowan Cox Craig
  Crane Crawford Crosby Cross Cruz Cuevas Cummings Cunningham Curry Curtis Dalton Daniel Daniels Daugherty
  Davenport David Davidson Davies Davila Davis Dawson Day Dean Decker Dejesus Delacruz Delaney Deleon
  Delgado Dennis Desai Diaz Dickerson Dickson Dillon Dixon Dodson Dominguez Donaldson Donovan Dorsey
  Dougherty Douglas Downs Doyle Drake Duarte Dudley Duffy Duke Duncan Dunlap Dunn Duran Durham Dyer Eaton
  Edwards Elliott Ellis Ellison Emerson England English Erickson Escobar Esparza Espinoza Estes Estrada
  Evans Everett Ewing Farley Farmer Farrell Faulkner Ferguson Fernandez Ferrell Fields Figueroa Finch Finley
  Fischer Fisher Fitzgerald Fitzpatrick Fleming Fletcher Flores Flowers Floyd Flynn Foley Ford Foreman
  Foster Fowler Fox Francis Franco Frank Franklin Frazier Frederick Freeman French Friedman Frost Fry Frye
  Fuentes Fuller Gaines Gallagher Gallegos Galloway Galvan Gamble Garcia Gardner Garner Garrett Garrison
  Garza Gates Gentry George Gibbs Gibson Gilbert Giles Gill Gillespie Gilliam Gilmore Glass Glenn Glover
  Golden Goldstein Gomez Gonzales Gonzalez Good Goodman Goodwin Gordon Gould Graham Grant Graves Gray Green
  Greene Greer Gregory Griffin Griffith Grimes Gross Guerra Guerrero Gupta Gutierrez Guzman Haas Hahn Hale
  Haley Hall Hamilton Hammond Hampton Hancock Hanna Hansen Hanson Hardin Harding Hardy Harmon Harper Harrell
  Harrington Harris Harrison Hart Hartman Harvey Hatfield Hawkins Hayden Hayes Haynes Heath Hebert Henderson
  Hendricks Hendrix Henry Hensley Henson Herman Hernandez Herrera Herring Hess Hester Hickman Hicks Higgins
  Hill Hines Hinton Hobbs Hodge Hodges Hoffman Hogan Holden Holland Holloway Holmes Holt Hood Hooper Hoover
  Hopkins Hopper Horn Horne Horton House Houston Howard Howe Howell Huang Hubbard Huber Hudson Huerta Huff
  Huffman Hughes Hull Humphrey Hunt Hunter Hurley Hurst Hutchinson Huynh Ibarra Ingram Irwin Jackson Jacobs
  Jacobson James Jarvis Jefferson Jenkins Jennings Jensen Jimenez Johns Johnson Johnston Jones Jordan Joseph
  Joyce Juarez Kane Kapoor Kaufman Keith Keller Kelley Kelly Kemp Kennedy Kent Kerr Key Khan Kim King Kirby
  Kirk Klein Kline Knapp Knight Knox Koch Kramer Krause Krueger Lam Lamb Lambert Landry Lane Lang Lara
  Larsen Larson Lawrence Lawson Le Leach Leal Leblanc Lee Leon Leonard Lester Levine Levy Lewis Li Lin
  Lindsey Little Liu Livingston Lloyd Logan Long Lopez Love Lowe Lowery Lozano Lucas Lucero Lugo Luna Lutz
  Lynch Lynn Lyons Macdonald Macias Mack Madden Maddox Mahoney Maldonado Malone Mann Manning Marks Marquez
  Marsh Marshall Martin Martinez Mason Massey Mata Mathews Mathis Matthews Maxwell May Mayer Maynard Mayo
  Mays McBride McCall McCann McCarthy McClain McClure McConnell McCormick McCoy McCullough McDaniel McDonald
  McDowell McFarland McGee McGrath McGuire McIntosh McIntyre McKay McKee McKenzie McKinney McKnight
  McLaughlin McLean McMahon McMillan McNeil McPherson Meadows Medina Medrano Mehta Mejia Melendez Melton
  Mendez Mendoza Mercado Mercer Merritt Meyer Meyers Meza Michael Middleton Miles Miller Mills Miranda
  Mitchell Molina Monroe Montes Montgomery Montoya Moody Moon Moore Mora Morales Moran Moreno Morgan Morris
  Morrison Morrow Morse Morton Moses Mosley Moss Moyer Mueller Mullen Mullins Munoz Murillo Murphy Murray
  Myers Nash Navarro Neal Nelson Newman Newton Nguyen Nichols Nicholson Nielsen Nixon Noble Nolan Norman
  Norris Norton Novak Nunez O'Brien Ochoa O'Connell O'Connor Odom O'Donnell Oliver Olsen Olson O'Neal
  O'Neill Orozco Orr Ortega Ortiz Osborn Osborne Owen Owens Pace Pacheco Padilla Page Palmer Parker Parks
  Parrish Parsons Patel Patrick Patterson Patton Paul Payne Pearson Peck Pena Pennington Perez Perkins Perry
  Peters Petersen Peterson Petty Pham Phelps Phillips Pierce Pineda Pittman Pitts Ponce Poole Pope Porter
  Potter Potts Powell Powers Pratt Preston Price Prince Proctor Pruitt Pugh Quinn Quintero Ramirez Ramos
  Ramsey Randall Randolph Rangel Rasmussen Ray Raymond Reed Reese Reeves Reid Reilly Reyes Reynolds Rhodes
  Rice Rich Richard Richards Richardson Richmond Riddle Riggs Riley Rios Ritter Rivas Rivera Rivers Roach
  Robbins Roberson Roberts Robertson Robinson Robles Rocha Rodgers Rodriguez Rogers Rojas Roman Romero
  Rosales Rosario Rose Rosen Ross Roth Rowe Rowland Roy Rubio Ruiz Rush Russell Russo Ryan Salas Salazar
  Salinas Sampson Sanchez Sanders Sandoval Sanford Santana Santiago Santos Saunders Savage Sawyer Schaefer
  Schmidt Schneider Schroeder Schultz Schwartz Scott Sellers Serrano Sexton Shaffer Shah Shannon Sharma
  Sharp Shaw Shelton Shepard Shepherd Sheppard Sherman Shields Short Silva Simmons Simon Simpson Sims Singh
  Singleton Skinner Sloan Small Smith Snow Snyder Solis Solomon Sosa Soto Sparks Spears Spence Spencer
  Stafford Stanley Stanton Stark Steele Stein Stephens Stephenson Stevens Stevenson Stewart Stokes Stone
  Stout Strickland Strong Stuart Suarez Sullivan Summers Sutton Swanson Sweeney Sykes Tanaka Tanner Tate
  Taylor Terrell Terry Thomas Thompson Thornton Todd Torres Townsend Tran Travis Trevino Trujillo Tucker
  Turner Tyler Underwood Valdez Valencia Valentine Valenzuela Vance Vang Vargas Vasquez Vaughan Vaughn
  Vazquez Vega Velasquez Velez Villa Villanueva Villarreal Vincent Vu Wade Wagner Walker Wall Wallace Waller
  Walls Walsh Walter Walters Walton Wang Ward Ware Warner Warren Washington Waters Watkins Watson Watts
  Weaver Webb Weber Webster Weeks Weiss Welch Wells West Whitaker White Whitehead Whitney Wiggins Wilcox
  Wiley Wilkerson Wilkins Wilkinson Williams Williamson Willis Wilson Winters Wise Wolf Wolfe Wong Wood
  Woodard Woods Woodward Wright Wu Wyatt Yamamoto Yang Yates York Young Yu Zamora Zapata Zavala Zhang Zhao
  Zimmerman Zuniga
`);
