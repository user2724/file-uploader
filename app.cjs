const express = require("express")
const path = require("node:path")
const app = express()
const bcrypt = require("bcryptjs")
require('dotenv').config({ override: true })
//const session = require("express-session")
const passport = require("passport")
const LocalStrategy = require('passport-local').Strategy
const flash = require('connect-flash')
const multer = require("multer")
const expressLayouts = require('express-ejs-layouts')
const upload = multer({ /*dest: 'uploads/'*/
    storage: multer.memoryStorage(),
    //limits: { fileSize: 10 * 1024 * 1024}
})
const { createClient } = require("@supabase/supabase-js")

const supabaseUrl = process.env.SUPABASE_URL

const supabaseApiKey = process.env.SUPABASE_API_KEY

if (!supabaseUrl || !/^https?:\/\//i.test(supabaseUrl)) {
    throw new Error("SUPABASE_URL must be the full project URL (for example, https://<project-ref>.supabase.co), not an API key.")
}
console.log("Supabase host:", new URL(supabaseUrl).hostname)
if (!supabaseApiKey) {
    throw new Error("SUPABASE_API_KEY is required.")
}

const supabase = createClient(supabaseUrl, supabaseApiKey)

app.set("view engine", "ejs")
app.set("views", path.join(__dirname, "views"))
app.use(express.static(path.join(__dirname, 'css')))
app.use(expressLayouts)
app.set('layout', 'main')



const { body, validationResult } = require("express-validator")

const expressSession = require('express-session');
app.use(express.urlencoded({ extended: false }));

const { PrismaPg } = require('@prisma/adapter-pg');  // For other db adapters, see Prisma docs
const { PrismaClient } = require('./generated/prisma/client');
const { PrismaSessionStore } = require('@quixo3/prisma-session-store');

 // DATABASE_URL defined in env file included in prisma.config.js; see Prisma docs
const connectionString = `${process.env.DATABASE_URL}`;
const adapter = new PrismaPg({ connectionString });
const prisma = new PrismaClient({ adapter });



app.use(
  expressSession({
    cookie: {
     maxAge: 7 * 24 * 60 * 60 * 1000 // ms
    },
    secret: process.env.SECRET_KEY,
    resave: false,
    saveUninitialized: false,
    store: new PrismaSessionStore(
      prisma,
      {
        checkPeriod: 2 * 60 * 1000,  //ms
        dbRecordIdIsSessionId: true,
        dbRecordIdFunction: undefined,
      }
    )
  })
);

app.use(passport.initialize());
app.use(passport.session());
app.use(flash());
app.use((req, res, next) => {
    res.locals.user = req.user;
    next();
});




async function start() {
    const { prisma } = await import("./lib/prisma.js")
    

    app.get("/", async (req, res) => {
        try {
            const users = await prisma.user.findMany();
           
            let files = []
            let folders = []

            if ( req.user) {
                 files = await prisma.file.findMany({
                where: { authorId: req.user.id},
                include: { folder: true }            
                 })

                folders = await prisma.folder.findMany({
                    where: { authorId: req.user.id},
                    include: { files: true }
            })
        
            console.log(req.user)
        }
            res.render("index.ejs", { files, folders, errorMessage: req.flash('error') })
            //const files = req.user.files
            console.log("folders: ", folders)
            
            
        } catch (error) {
            console.error(error)
            res.status(500).send("ERROR LOADING DATA")
        }
    })

    app.get("/files", async (req, res) => {
            if (!req.user) { return res.status(401).send("You are not authorized to view this page.")}
let files = []
let folders = []

if ( req.user) {
                 files = await prisma.file.findMany({
                where: { authorId: req.user.id},
                include: { folder: true }            
                 })

                 folders = await prisma.folder.findMany({
                    where: { authorId: req.user.id},
                    include: { files: true }
            })
                }

                
       res.render("files", { files, folders, errorMessage: req.flash('error') })
       console.log("files: ", files)
    })

app.post("/upload-file", upload.single('filename'), async (req, res, next) => {
    if (!req.user) { return res.status(401).send("You are not authorized to view this page.")}
try {
    if (!req.user) { return res.status(400).send("Please log in.")}
    if (!req.file) { return res.status(401).send("No file uploaded. ")}
//if (req.file.size > 10000000) { return res.status(401).send("File too large. File size cannot exceed 10 MB.")}
    const safeName = req.file.originalname.replace(/[^\w.\-]/g, "_")
    const filePath = `${req.user.id}/${Date.now()}-${safeName}`

    const { error } = await supabase.storage
    .from("avatars")
    .upload(filePath, req.file.buffer, {
        contentType: req.file.mimetype,
        upsert: false   
    })

    if (error) throw error

    const { data } = supabase.storage.from("avatars").getPublicUrl(filePath)

    await prisma.file.create({
        data : {
            fileUrl: data.publicUrl,
            filename: req.file.originalname,
            size: String(req.file.size),
            authorId: req.user.id
        }
    })
res.redirect("/files")
} catch (err) {
    if ( err.code === 'EntityTooLarge') { 
        return res.status(413).send("File size too large. File size cannot exceed 10 MB.")
    }
    console.error("Upload failed:", err)
    if (res.headersSent) {
        return next(err)
    }
    return res.status(500).send("Upload failed.")
}

})

app.get("/file/:id", async (req, res) => {
    if (!req.user) { return res.status(401).send("You are not authorized to view this page.")}
    const fileId = Number(req.params.id) 

    const file = await prisma.file.findUnique({
        where: { id: fileId, authorId: req.user.id }
    })


let folders = []

if ( req.user) {
                 folders = await prisma.folder.findMany({
                    where: { authorId: req.user.id},
                    include: { files: true }
            })
                }

res.render("file", { file: file, folders, errorMessage: req.flash('error')})
})

app.get("/open-file/:id", async (req, res, next) => {
    if (!req.user) { return res.status(401).send("You are not authorized to view this page.")}
    const fileId = Number(req.params.id)
    
    const file = await prisma.file.findFirst({
        where: { id: fileId, authorId: req.user.id }
    })

   
    return res.redirect(file.fileUrl)
})

app.post("/delete-file/:id", async (req, res) => {
        if (!req.user) { return res.status(401).send("You are not authorized to view this page.")}
    const fileId = Number(req.params.id)

     await prisma.file.delete({
        where: { id: fileId, authorId: req.user.id }
    }) 

    res.redirect("/files")
})



app.post("/move-file/:id", async (req, res) => {
    if (!req.user) { return res.status(401).send("You are not authorized to view this page.")}
    const fileId = Number(req.params.id) // The file that you are selecting
    const folderId = Number(req.body.folderId)
    if (!Number.isInteger(folderId) || folderId <= 0) {
        return res.status(400).send("Invalid folder.")
    }

    const folder = await prisma.folder.findFirst({
        where: { id: folderId, authorId: req.user.id }
    })
    if (!folder) {
        return res.status(404).send("Folder not found.")
    }


    const file = await prisma.file.update({
        where: { id: fileId, authorId: req.user.id },

        data: { 
            folder: { connect: { id: folder.id } }
            
        },

        include: {
            folder: true
            
        },

    })
    res.redirect("/files")
    console.log("Updated File: ", file)
})

app.get("/download-file/:id", async (req, res) => {
        if (!req.user) { return res.status(401).send("You are not authorized to view this page.")}

    const fileId = Number(req.params.id)
    const file = await prisma.file.findUnique({
        where: { id: fileId, authorId: req.user.id }
    })
if (!file) { return res.status(401).send("File not found.")}

/*const safeFilename = path.basename(req.params.filename)
const filePath = path.join(__dirname, 'files', safeFilename)

res.download(filePath, (err) => {
    if (err && !res.headersSent) {
        res.status(404).send('Requested file does not exist.')
    }
})*/

res.redirect(`${file.fileUrl}?download=${encodeURIComponent(file.filename)}`)

})

app.post("/add-file", async (req, res) => {
        if (!req.user) { return res.status(401).send("You are not authorized to view this page.")}
    const { fileUrl } = req.body
    const user = await prisma.user.update({
        where: { id: req.user.id },
        data: { 
            files: {
            create: {
                fileUrl: fileUrl,
                filename: fileUrl,
                size: null,
                folder: "main"

            },
            include: {
                files: true,
                folders: true
            }
        } 
    }
    })
    console.log("Updated User: ", user)
    res.redirect("/files")
})


app.post("/add-folder", async (req, res) => {
        if (!req.user) { return res.status(401).send("You are not authorized to view this page.")}
    const { folderName, files } = req.body

    const user = await prisma.user.update({
        where: {id: req.user.id},
        data: {
folders: {
    create: {
        folderName: folderName,
        files: files
    },
}
        },
        include: {
            files: true,
            folders: true
        },
         

    })

    console.log("Updated user: ", user)
    res.redirect("/folders")
})

app.get("/folders", async (req, res) => {
        if (!req.user) { return res.status(401).send("You are not authorized to view this page.")}
    const allFolders = await prisma.folder.findMany({
        where: { authorId: req.user.id },
        include: 
        {
            _count: {
                select: { files: true}
            }
         }
    })
    res.render("folders.ejs", { allFolders: allFolders})
})

app.get("/folder/:id", async (req, res) => {
    
    const folderId = Number(req.params.id)
const chosenFolder = await prisma.folder.findUnique({
    where: { id: folderId},
    include: {files: true}
})
const folderFiles = chosenFolder?.files // accesses all files of the chosen folder
res.render("folder.ejs", { chosenFolder: chosenFolder, folderFiles: folderFiles})

})

app.post("/delete-folder/:id", async (req, res) => {
    if (!req.user) { return res.status(401).send("You are not authorized to view this page.")}
    const folderId = Number(req.params.id)

    await prisma.folder.delete({
        where: { id: folderId }
    })
    res.redirect("/folders")
})

    app.get("/sign-up", (req, res) => {
        res.render("sign-up.ejs", {error: null, email: null, name: null})
    })

const nameErr = "must be between 1 and 25 characters."
const alphaErr = "must contain only letters."
const emailErr = "Please provide a valid email address."
const passwordErr = "must be at least 6 characters."


    app.post("/sign-up", [

body("name").trim()
.isLength({ min: 1, max: 25}).withMessage(`Name ${nameErr}`),
body("email")
.isEmail().withMessage(`${emailErr}`),
body("password")
.isLength({min: 6}).withMessage(`Password ${passwordErr}`),
body("confirmPassword")
.custom((value, { req }) => {
        if ( value !== req.body.password) {
            throw new Error("Passwords do not match.")
        }
        return true 
    })

    ], async (req, res) => {

const errors = validationResult(req)
    if (!errors.isEmpty()) {
        return res.status(400).render("sign-up", {
            errors: errors.array(),
            formData: req.body,
            
        })
    }
    
    const { email, name, password, files, folders } = req.body
        const hashedPassword = await bcrypt.hash(password, 10)

        try {
            const user = await prisma.user.create({
                data: {
                    email: email,
                    name: name,
                    password: hashedPassword,
                    files: files,
                    folders: folders
                },
                include: {
                    files: true,
                    folders: true
                }
            })

            console.log("New User: ", user)
            res.redirect("/")
        } catch (error) {
            if (
                error &&
                typeof error === "object" &&
                "code" in error &&
                error.code === "P2002"
            ) {
                return res.status(409).render("sign-up.ejs", {
                    error: "An account with this email already exists.",
                    name,
                    email
                })
            }

            console.error("Failed to create user:", error)
            res.status(500).send("Unable to create account. Please try again.")
        }
    })

 passport.use(
    new LocalStrategy({usernameField: 'email'}, async (email, password, done) => {
        try {
const user = await prisma.user.findUnique({
    where: { email: email }
})

if (!user) {
    return done(null, false, { message: "There is no account with this email. Please try again." })
}

const match = await bcrypt.compare(password, user.password)
if (!match) {
    return done(null, false, {message: "Incorrect Password. Please try again."})
}
return done(null, user)
        } catch (error) {
            return done(error)
        }
    })
 )

 passport.serializeUser((user, done) => {    
    done(null, user.id)
})

passport.deserializeUser(async (id, done) => {
    try {
       const user = await prisma.user.findUnique({
        where: {id: id},
        include: {
            files: true
        }
       })

        done(null, user)
    } catch (err) {
        done(err)
    }
})
    
    app.post("/",
        passport.authenticate("local", {
            successRedirect: "/",
            failureRedirect: "/",
            failureMessage: true,
            failureFlash: true
        })


    )

 app.post("/log-out", (req, res, next) => {
    req.logout((err) => {
        if (err) {
            return next(err)
        }
    })
    res.redirect("/")
})   

    const PORT = process.env.PORT || 5000

    app.listen(PORT, (error) => {
        if (error) {
            throw error
        }
        console.log(`App is listening on port ${PORT}!`)
    })
}

start().catch((error) => {
    console.error("Failed to start app:", error)
    process.exitCode = 1
})